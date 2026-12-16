import crypto from "node:crypto";
import {
  chooseBotBid,
  chooseBotCard,
  chooseBotLeaderVote,
  getPrivatePlayerHand,
  getPublicGameView,
  playTrickCard,
  runInitialDealerSelectionAndStartRound1,
  submitLeaderVote,
  submitTeamBid,
  type BotDifficulty,
  type GameState,
  type Player,
  type RngFn,
} from "@/engine";
import type { PublicRoomEventType } from "@/lib/realtime/types";
import { RepositoryError, type GameRepository } from "./game-repository";
import {
  NoopRealtimeBroadcaster,
  type RealtimeBroadcaster,
} from "./realtime-broadcaster";

export function isBotControlled(player: Player): boolean {
  return Boolean(player.isBot || player.botTakeoverActive);
}

function getBotDifficulty(player: Player): BotDifficulty {
  return player.botDifficulty ?? "normal";
}

/**
 * Serverless-compatible, atomic bot action orchestrator.
 * Advances any pending bot turns (permanent bots or temporary disconnection takeovers)
 * one atomic versioned transition at a time. Stale decisions on version conflicts
 * are automatically cancelled without corrupting state.
 */
export class BotOrchestrator {
  constructor(
    private readonly repo: GameRepository,
    private readonly rng: RngFn,
    private readonly broadcaster: RealtimeBroadcaster = new NoopRealtimeBroadcaster()
  ) {}

  async advanceBotsForRoom(
    roomId: string,
    maxSteps = 20
  ): Promise<{ stepsExecuted: number; finalPhase: string | null }> {
    let stepsExecuted = 0;
    let lastKnownPhase: string | null = null;

    for (let step = 0; step < maxSteps; step++) {
      const context = await this.repo.loadGameContext(roomId);
      if (!context) {
        return { stepsExecuted, finalPhase: null };
      }

      const { state } = context;
      lastKnownPhase = state.phase;
      if (state.phase === "team_setup" || state.phase === "completed") {
        return { stepsExecuted, finalPhase: state.phase };
      }

      let nextState: GameState | null = null;
      let actionType = "";
      let eventType: PublicRoomEventType = "card_played";
      let actingPlayerId: string | undefined;

      if (state.phase === "leader_election") {
        const votedIds = new Set(state.leaderVotes.map((v) => v.voterPlayerId));
        const pendingBot = state.players.find(
          (p) => isBotControlled(p) && !votedIds.has(p.id)
        );
        if (!pendingBot) {
          return { stepsExecuted, finalPhase: state.phase };
        }

        const candidateId = chooseBotLeaderVote({
          botPlayer: pendingBot,
          players: state.players,
          config: state.config,
          difficulty: getBotDifficulty(pendingBot),
          rng: this.rng,
        });

        const voteRes = submitLeaderVote(
          state,
          pendingBot.id,
          candidateId,
          this.rng
        );
        if (!voteRes.ok) {
          return { stepsExecuted, finalPhase: state.phase };
        }
        nextState = voteRes.value;
        if (nextState.phase === "dealer_selection") {
          const dealerRes = runInitialDealerSelectionAndStartRound1(
            nextState,
            this.rng
          );
          if (!dealerRes.ok) {
            return { stepsExecuted, finalPhase: state.phase };
          }
          nextState = dealerRes.value;
          eventType = "round_dealt";
        } else {
          eventType = "leader_voted";
        }
        actionType = "bot_vote_leader";
        actingPlayerId = pendingBot.id;
      } else if (state.phase === "bidding" && state.currentRound) {
        const expectedTeamId =
          state.currentRound.biddingTeamOrder[
            state.currentRound.currentBiddingTeamIndex
          ];
        const team = state.teams.find((t) => t.id === expectedTeamId);
        const leader = team?.leaderPlayerId
          ? state.players.find((p) => p.id === team.leaderPlayerId)
          : undefined;

        if (!team || !leader || !isBotControlled(leader)) {
          return { stepsExecuted, finalPhase: state.phase };
        }

        const botHand = getPrivatePlayerHand(state, leader.id);
        const publicView = getPublicGameView(state);
        const bidAmount = chooseBotBid({
          botPlayerId: leader.id,
          botHand,
          publicContext: publicView,
          difficulty: getBotDifficulty(leader),
          rng: this.rng,
        });

        const bidRes = submitTeamBid(state, team.id, leader.id, bidAmount);
        if (!bidRes.ok) {
          return { stepsExecuted, finalPhase: state.phase };
        }
        nextState = bidRes.value;
        actionType = "bot_submit_bid";
        eventType = "bid_submitted";
        actingPlayerId = leader.id;
      } else if (state.phase === "playing" && state.currentRound) {
        const activeTrick =
          state.currentRound.tricks[state.currentRound.currentTrickIndex];
        if (!activeTrick || activeTrick.status !== "in_progress") {
          return { stepsExecuted, finalPhase: state.phase };
        }

        const turnPlayerId = state.seats[activeTrick.currentTurnSeatIndex];
        const turnPlayer = state.players.find((p) => p.id === turnPlayerId);
        if (!turnPlayer || !isBotControlled(turnPlayer)) {
          return { stepsExecuted, finalPhase: state.phase };
        }

        const botHand = getPrivatePlayerHand(state, turnPlayer.id);
        const publicView = getPublicGameView(state);
        const card = chooseBotCard({
          botPlayerId: turnPlayer.id,
          botHand,
          publicContext: publicView,
          difficulty: getBotDifficulty(turnPlayer),
          rng: this.rng,
        });

        const playRes = playTrickCard(state, turnPlayer.id, card, this.rng);
        if (!playRes.ok) {
          return { stepsExecuted, finalPhase: state.phase };
        }
        nextState = playRes.value;
        actionType = "bot_play_card";
        actingPlayerId = turnPlayer.id;

        const roundAdvanced =
          nextState.currentRoundNumber > state.currentRoundNumber;
        eventType =
          nextState.phase === "completed"
            ? "game_completed"
            : roundAdvanced
              ? "round_dealt"
              : "card_played";
      }

      if (!nextState) {
        return { stepsExecuted, finalPhase: state.phase };
      }

      try {
        const committed = await this.repo.commitStateTransition({
          context,
          nextState,
          userId: null,
          actionType,
          expectedVersion: context.version,
          idempotencyKey: crypto.randomUUID(),
          responsePayload: {
            ok: true,
            botPlayerId: actingPlayerId,
          },
        });

        stepsExecuted++;
        lastKnownPhase = nextState.phase;

        if (!committed.duplicate) {
          await this.broadcaster.broadcastPublicEvent(
            {
              type: eventType,
              roomId: context.roomId,
              version: committed.version,
              phase: nextState.phase,
              timestamp: new Date().toISOString(),
            },
            getPublicGameView(nextState)
          );

          if (eventType === "round_dealt" && nextState.currentRound) {
            for (const [pid, hand] of Object.entries(
              nextState.currentRound.hands
            )) {
              const uid = context.userIdByPlayerId.get(pid);
              if (!uid) continue;
              await this.broadcaster.sendPrivateHand({
                type: "hand_updated",
                roomId: context.roomId,
                userId: uid,
                roundNumber: nextState.currentRound.roundNumber,
                version: committed.version,
                hand,
              });
            }
          }
        }
      } catch (err) {
        // Cancel stale bot decision cleanly if a human acted or reconnected concurrently
        if (err instanceof RepositoryError && err.code === "VERSION_CONFLICT") {
          continue;
        }
        throw err;
      }
    }

    return { stepsExecuted, finalPhase: lastKnownPhase };
  }

  /**
   * Checks for disconnected humans past `config.disconnectGracePeriodSeconds` (default 20s)
   * when `disconnectPolicy === "temporary_bot_takeover"`, activates takeover atomically,
   * and advances any pending bot turns.
   */
  async sweepDisconnectedPlayers(
    roomId: string,
    nowMs: number = Date.now()
  ): Promise<{ takeoversActivated: number; stepsExecuted: number }> {
    const context = await this.repo.loadGameContext(roomId);
    if (!context) {
      return { takeoversActivated: 0, stepsExecuted: 0 };
    }

    const { state } = context;
    if (
      state.phase !== "leader_election" &&
      state.phase !== "bidding" &&
      state.phase !== "playing"
    ) {
      return { takeoversActivated: 0, stepsExecuted: 0 };
    }

    let takeoversActivated = 0;
    if (state.config.disconnectPolicy === "temporary_bot_takeover") {
      const graceMs = (state.config.disconnectGracePeriodSeconds ?? 20) * 1000;
      for (const player of state.players) {
        if (player.isBot || player.botTakeoverActive) continue;
        if (!player.lastSeenAt) continue;

        const lastSeenMs = Date.parse(player.lastSeenAt);
        if (!Number.isNaN(lastSeenMs) && nowMs - lastSeenMs >= graceMs) {
          await this.repo.setTemporaryBotTakeover({
            roomId,
            playerId: player.id,
            active: true,
            difficulty: player.botDifficulty ?? "normal",
          });
          takeoversActivated++;
        }
      }

      if (takeoversActivated > 0) {
        const updated = await this.repo.loadGameContext(roomId);
        if (updated) {
          await this.broadcaster.broadcastPublicEvent(
            {
              type: "player_presence",
              roomId,
              version: updated.version,
              phase: updated.state.phase,
              timestamp: new Date().toISOString(),
            },
            getPublicGameView(updated.state)
          );
        }
      }
    }

    const { stepsExecuted } = await this.advanceBotsForRoom(roomId);
    return { takeoversActivated, stepsExecuted };
  }

  /**
   * Scheduled worker entry point: sweeps all active rooms for stale humans and pending bot turns.
   */
  async processAllActiveRooms(nowMs: number = Date.now()): Promise<{
    roomsChecked: number;
    takeoversActivated: number;
    stepsExecuted: number;
  }> {
    const roomIds = await this.repo.listActiveGameRoomIds();
    let takeoversActivated = 0;
    let stepsExecuted = 0;

    for (const roomId of roomIds) {
      const res = await this.sweepDisconnectedPlayers(roomId, nowMs);
      takeoversActivated += res.takeoversActivated;
      stepsExecuted += res.stepsExecuted;
    }

    return {
      roomsChecked: roomIds.length,
      takeoversActivated,
      stepsExecuted,
    };
  }
}
