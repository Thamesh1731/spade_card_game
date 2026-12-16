import {
  getPrivatePlayerHand,
  getPublicGameView,
  lockSeatingAndStartGame,
  playTrickCard,
  runInitialDealerSelectionAndStartRound1,
  setPlayerSeat,
  setPlayerTeam,
  submitLeaderVote,
  submitTeamBid,
  type Card,
  type EngineResult,
  type GameState,
  type RngFn,
} from "@/engine";
import {
  RepositoryError,
  type GameRepository,
  type LoadedGameContext,
} from "./game-repository";
import {
  NoopRealtimeBroadcaster,
  type RealtimeBroadcaster,
} from "./realtime-broadcaster";
import type { PublicRoomEventType } from "@/lib/realtime/types";

function unwrapOrThrow<T>(res: EngineResult<T>, status = 400): T {
  if (!res.ok) {
    throw new RepositoryError(res.code, res.message, status);
  }
  return res.value;
}

/**
 * Authoritative game service orchestrating Phase 1 engine rules with repository persistence.
 * Never duplicates game logic; delegates all rule checks to `src/engine/`.
 */
export class GameService {
  constructor(
    private readonly repo: GameRepository,
    private readonly rng: RngFn,
    private readonly broadcaster: RealtimeBroadcaster = new NoopRealtimeBroadcaster()
  ) {}

  private async emitPublicUpdate(
    roomId: string,
    type: PublicRoomEventType,
    version: number,
    nextState: GameState
  ) {
    await this.broadcaster.broadcastPublicEvent(
      {
        type,
        roomId,
        version,
        phase: nextState.phase,
        timestamp: new Date().toISOString(),
      },
      getPublicGameView(nextState)
    );
  }

  private async emitPrivateHands(
    context: LoadedGameContext,
    nextState: GameState,
    version: number,
    onlyPlayerId?: string
  ) {
    if (!nextState.currentRound) return;
    const roundNumber = nextState.currentRound.roundNumber;
    for (const [playerId, hand] of Object.entries(nextState.currentRound.hands)) {
      if (onlyPlayerId && playerId !== onlyPlayerId) continue;
      const userId = context.userIdByPlayerId.get(playerId);
      if (!userId) continue;
      await this.broadcaster.sendPrivateHand({
        type: "hand_updated",
        roomId: context.roomId,
        userId,
        roundNumber,
        version,
        hand,
      });
    }
  }

  private async requireMemberContext(
    roomId: string,
    userId: string
  ): Promise<{ context: LoadedGameContext; playerId: string }> {
    const context = await this.repo.loadGameContext(roomId);
    if (!context) {
      throw new RepositoryError("ROOM_NOT_FOUND", "Room not found.", 404);
    }
    const playerId = context.playerIdByUserId.get(userId);
    if (!playerId) {
      throw new RepositoryError(
        "FORBIDDEN",
        "You are not a member of this room.",
        403
      );
    }
    return { context, playerId };
  }

  async assignTeam(params: {
    roomId: string;
    actorUserId: string;
    targetPlayerId?: string;
    teamId: string;
    expectedVersion: number;
    idempotencyKey: string;
  }) {
    const { context, playerId } = await this.requireMemberContext(
      params.roomId,
      params.actorUserId
    );
    const targetPid = params.targetPlayerId ?? playerId;

    // Only host can assign another player's team; any player can assign themselves
    if (targetPid !== playerId && context.hostUserId !== params.actorUserId) {
      throw new RepositoryError(
        "FORBIDDEN",
        "Only the room host can assign teams for other players.",
        403
      );
    }

    const nextState = unwrapOrThrow(
      setPlayerTeam(context.state, targetPid, params.teamId),
      400
    );

    const result = await this.repo.commitStateTransition({
      context,
      nextState,
      userId: params.actorUserId,
      actionType: "assign_team",
      expectedVersion: params.expectedVersion,
      idempotencyKey: params.idempotencyKey,
      responsePayload: {
        ok: true,
        publicState: getPublicGameView(nextState),
      },
    });
    if (!result.duplicate) {
      await this.emitPublicUpdate(params.roomId, "team_updated", result.version, nextState);
    }
    return result;
  }

  async selectSeat(params: {
    roomId: string;
    userId: string;
    targetPlayerId?: string;
    seatIndex: number;
    expectedVersion: number;
    idempotencyKey: string;
  }) {
    const { context, playerId } = await this.requireMemberContext(
      params.roomId,
      params.userId
    );
    const actingPlayerId = params.targetPlayerId ?? playerId;

    if (actingPlayerId !== playerId) {
      const targetPlayer = context.state.players.find(
        (p) => p.id === actingPlayerId
      );
      if (context.hostUserId !== params.userId || !targetPlayer?.isBot) {
        throw new RepositoryError(
          "FORBIDDEN",
          "Only the host can seat AI bot players.",
          403
        );
      }
    }

    // Run engine validation first
    const nextState = unwrapOrThrow(
      setPlayerSeat(context.state, actingPlayerId, params.seatIndex),
      409
    );

    if (actingPlayerId !== playerId) {
      const result = await this.repo.commitStateTransition({
        context,
        nextState,
        userId: params.userId,
        actionType: "seat_bot",
        expectedVersion: params.expectedVersion,
        idempotencyKey: params.idempotencyKey,
        responsePayload: {
          playerId: actingPlayerId,
          seatIndex: params.seatIndex,
        },
      });
      await this.emitPublicUpdate(
        params.roomId,
        "seat_updated",
        result.version,
        nextState
      );
      return {
        playerId: actingPlayerId,
        seatIndex: params.seatIndex,
        version: result.version,
      };
    }

    const result = await this.repo.selectSeatAtomic({
      roomId: params.roomId,
      userId: params.userId,
      seatIndex: params.seatIndex,
      expectedVersion: params.expectedVersion,
      idempotencyKey: params.idempotencyKey,
    });
    await this.emitPublicUpdate(params.roomId, "seat_updated", result.version, nextState);
    return result;
  }

  async startGame(params: {
    roomId: string;
    userId: string;
    expectedVersion: number;
    idempotencyKey: string;
  }) {
    const { context } = await this.requireMemberContext(
      params.roomId,
      params.userId
    );
    if (context.hostUserId !== params.userId) {
      throw new RepositoryError(
        "FORBIDDEN",
        "Only the room host can start the game.",
        403
      );
    }

    const nextState = unwrapOrThrow(
      lockSeatingAndStartGame(context.state),
      400
    );

    const result = await this.repo.commitStateTransition({
      context,
      nextState,
      userId: params.userId,
      actionType: "start_game",
      expectedVersion: params.expectedVersion,
      idempotencyKey: params.idempotencyKey,
      responsePayload: {
        ok: true,
        publicState: getPublicGameView(nextState),
      },
    });
    if (!result.duplicate) {
      await this.emitPublicUpdate(params.roomId, "game_started", result.version, nextState);
    }
    return result;
  }

  async voteLeader(params: {
    roomId: string;
    userId: string;
    candidatePlayerId: string;
    expectedVersion: number;
    idempotencyKey: string;
  }) {
    const { context, playerId } = await this.requireMemberContext(
      params.roomId,
      params.userId
    );

    let nextState: GameState = unwrapOrThrow(
      submitLeaderVote(
        context.state,
        playerId,
        params.candidatePlayerId,
        this.rng
      ),
      400
    );

    // If all players voted and we entered dealer_selection, automatically run dealer selection & start Round 1
    if (nextState.phase === "dealer_selection") {
      nextState = unwrapOrThrow(
        runInitialDealerSelectionAndStartRound1(nextState, this.rng),
        500
      );
    }

    const dealtRound1 = nextState.phase === "bidding";
    const result = await this.repo.commitStateTransition({
      context,
      nextState,
      userId: params.userId,
      actionType: "vote_leader",
      expectedVersion: params.expectedVersion,
      idempotencyKey: params.idempotencyKey,
      responsePayload: {
        ok: true,
        publicState: getPublicGameView(nextState),
      },
    });
    if (!result.duplicate) {
      await this.emitPublicUpdate(
        params.roomId,
        dealtRound1 ? "round_dealt" : "leader_voted",
        result.version,
        nextState
      );
      if (dealtRound1) {
        await this.emitPrivateHands(context, nextState, result.version);
      }
    }
    return result;
  }

  async runDealerSelection(params: {
    roomId: string;
    userId: string;
    expectedVersion: number;
    idempotencyKey: string;
  }) {
    const { context } = await this.requireMemberContext(
      params.roomId,
      params.userId
    );
    if (context.hostUserId !== params.userId) {
      throw new RepositoryError(
        "FORBIDDEN",
        "Only the host can trigger dealer selection.",
        403
      );
    }

    const nextState = unwrapOrThrow(
      runInitialDealerSelectionAndStartRound1(context.state, this.rng),
      400
    );

    const result = await this.repo.commitStateTransition({
      context,
      nextState,
      userId: params.userId,
      actionType: "dealer_selection",
      expectedVersion: params.expectedVersion,
      idempotencyKey: params.idempotencyKey,
      responsePayload: {
        ok: true,
        publicState: getPublicGameView(nextState),
      },
    });
    if (!result.duplicate) {
      await this.emitPublicUpdate(params.roomId, "round_dealt", result.version, nextState);
      await this.emitPrivateHands(context, nextState, result.version);
    }
    return result;
  }

  async submitBid(params: {
    roomId: string;
    userId: string;
    teamId: string;
    bidAmount: number;
    expectedVersion: number;
    idempotencyKey: string;
  }) {
    const cached = await this.repo.getIdempotentResponse(params.idempotencyKey);
    if (cached) {
      return {
        duplicate: true,
        version: Number(cached["version"] ?? params.expectedVersion),
        payload: cached,
      };
    }

    const { context, playerId } = await this.requireMemberContext(
      params.roomId,
      params.userId
    );

    const nextState = unwrapOrThrow(
      submitTeamBid(context.state, params.teamId, playerId, params.bidAmount),
      400
    );

    const result = await this.repo.commitStateTransition({
      context,
      nextState,
      userId: params.userId,
      actionType: "submit_bid",
      expectedVersion: params.expectedVersion,
      idempotencyKey: params.idempotencyKey,
      responsePayload: {
        ok: true,
        publicState: getPublicGameView(nextState),
      },
    });
    if (!result.duplicate) {
      await this.emitPublicUpdate(params.roomId, "bid_submitted", result.version, nextState);
    }
    return result;
  }

  async playCard(params: {
    roomId: string;
    userId: string;
    card: Card;
    expectedVersion: number;
    idempotencyKey: string;
  }) {
    const cached = await this.repo.getIdempotentResponse(params.idempotencyKey);
    if (cached) {
      return {
        duplicate: true,
        version: Number(cached["version"] ?? params.expectedVersion),
        payload: cached,
      };
    }

    const { context, playerId } = await this.requireMemberContext(
      params.roomId,
      params.userId
    );

    const nextState = unwrapOrThrow(
      playTrickCard(context.state, playerId, params.card, this.rng),
      400
    );

    const result = await this.repo.commitStateTransition({
      context,
      nextState,
      userId: params.userId,
      actionType: "play_card",
      expectedVersion: params.expectedVersion,
      idempotencyKey: params.idempotencyKey,
      responsePayload: {
        ok: true,
        publicState: getPublicGameView(nextState),
      },
    });
    if (!result.duplicate) {
      const roundAdvanced =
        nextState.currentRoundNumber > context.state.currentRoundNumber;
      const eventType =
        nextState.phase === "completed"
          ? "game_completed"
          : roundAdvanced
            ? "round_dealt"
            : "card_played";

      await this.emitPublicUpdate(params.roomId, eventType, result.version, nextState);

      if (roundAdvanced) {
        await this.emitPrivateHands(context, nextState, result.version);
      } else {
        await this.emitPrivateHands(context, nextState, result.version, playerId);
      }
    }
    return result;
  }

  async getPublicState(roomId: string, userId: string) {
    const { context, playerId } = await this.requireMemberContext(roomId, userId);
    return {
      roomId: context.roomId,
      roomCode: context.roomCode,
      roomStatus: context.roomStatus,
      hostUserId: context.hostUserId,
      myPlayerId: playerId,
      version: context.version,
      publicState: getPublicGameView(context.state),
    };
  }

  async reconnectPlayer(roomId: string, userId: string) {
    const { context, playerId } = await this.requireMemberContext(roomId, userId);
    const res = await this.repo.reconnectPlayerAtomic({ roomId, userId });
    const updated = res.wasTakeoverActive
      ? ((await this.repo.loadGameContext(roomId)) ?? context)
      : context;

    if (res.wasTakeoverActive) {
      await this.emitPublicUpdate(
        roomId,
        "player_presence",
        res.version,
        updated.state
      );
    }

    return {
      ok: true,
      roomId: updated.roomId,
      roomCode: updated.roomCode,
      roomStatus: updated.roomStatus,
      hostUserId: updated.hostUserId,
      myPlayerId: playerId,
      wasTakeoverActive: res.wasTakeoverActive,
      version: res.version,
      publicState: getPublicGameView(updated.state),
      hand: getPrivatePlayerHand(updated.state, playerId),
    };
  }

  async recordHeartbeat(roomId: string, userId: string) {
    await this.requireMemberContext(roomId, userId);
    await this.repo.recordHeartbeat(roomId, userId);
    return { ok: true, timestamp: new Date().toISOString() };
  }

  async getPrivateHand(roomId: string, userId: string) {
    const { context, playerId } = await this.requireMemberContext(roomId, userId);
    return {
      roomId: context.roomId,
      playerId,
      roundNumber: context.state.currentRoundNumber,
      hand: getPrivatePlayerHand(context.state, playerId),
    };
  }
}
