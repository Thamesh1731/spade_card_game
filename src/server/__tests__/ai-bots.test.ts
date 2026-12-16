import { describe, expect, it } from "vitest";
import {
  DEFAULT_ENGINE_CONFIG,
  chooseBotBid,
  chooseBotCard,
  createGameState,
  getLegalCards,
  getPublicGameView,
  type BotDifficulty,
  type Card,
  type GameState,
  type TrickPlay,
} from "@/engine";
import { createSeededRng } from "@/engine/__tests__/test-helpers";
import { BotOrchestrator } from "../bot-orchestrator";
import {
  RepositoryError,
  type CreateRoomInput,
  type CreateRoomOutput,
  type GameRepository,
  type JoinRoomOutput,
  type LoadedGameContext,
} from "../game-repository";
import { GameService } from "../game-service";

class InMemoryBotRepo implements GameRepository {
  private rooms = new Map<
    string,
    {
      roomId: string;
      roomCode: string;
      hostUserId: string;
      roomStatus: "lobby" | "in_progress" | "completed";
      gameId: string;
      version: number;
      state: GameState;
      userIdByPlayerId: Map<string, string>;
      playerIdByUserId: Map<string, string>;
    }
  >();
  private idempotency = new Map<string, Record<string, unknown>>();
  private seq = 1;

  async ensureProfile(): Promise<void> {}

  async createRoom(input: CreateRoomInput): Promise<CreateRoomOutput> {
    const roomId = `room-${this.seq}`;
    const gameId = `game-${this.seq}`;
    const playerId = `player-${this.seq}`;
    const roomCode = `BOT${String(this.seq).padStart(3, "0")}`;
    this.seq++;

    const teams = Array.from({ length: input.teamCount }, (_, i) => ({
      id: `team-${i}`,
      name: `Team ${String.fromCharCode(65 + i)}`,
    }));

    const state = createGameState({
      players: [{ id: playerId, name: input.displayName }],
      teams,
      config: { ...DEFAULT_ENGINE_CONFIG, ...input.config },
    });

    this.rooms.set(roomId, {
      roomId,
      roomCode,
      hostUserId: input.hostUserId,
      roomStatus: "lobby",
      gameId,
      version: 1,
      state: {
        ...state,
        players: state.players.map((p) => ({
          ...p,
          isBot: false,
          botDifficulty: null,
          botTakeoverActive: false,
          isConnected: true,
        })),
      },
      userIdByPlayerId: new Map([[playerId, input.hostUserId]]),
      playerIdByUserId: new Map([[input.hostUserId, playerId]]),
    });
    return { roomId, roomCode, gameId, playerId };
  }

  async joinRoom(
    userId: string,
    displayName: string,
    roomCode: string
  ): Promise<JoinRoomOutput> {
    const room = Array.from(this.rooms.values()).find(
      (r) => r.roomCode === roomCode
    )!;
    const playerId = `player-${this.seq++}`;
    room.userIdByPlayerId.set(playerId, userId);
    room.playerIdByUserId.set(userId, playerId);
    room.state = {
      ...room.state,
      players: [
        ...room.state.players,
        {
          id: playerId,
          name: displayName,
          teamId: null,
          seatIndex: null,
          isBot: false,
          botDifficulty: null,
          botTakeoverActive: false,
          isConnected: true,
        },
      ],
      seats: [...room.state.seats, null],
    };
    return {
      roomId: room.roomId,
      roomCode,
      gameId: room.gameId,
      playerId,
      alreadyJoined: false,
    };
  }

  async leaveRoom(): Promise<{ left: boolean }> {
    return { left: true };
  }

  async addBotPlayer(params: {
    roomId: string;
    botName: string;
    difficulty: BotDifficulty;
  }): Promise<{ playerId: string }> {
    const room = this.rooms.get(params.roomId)!;
    const playerId = `bot-${this.seq++}`;
    room.state = {
      ...room.state,
      players: [
        ...room.state.players,
        {
          id: playerId,
          name: params.botName,
          teamId: null,
          seatIndex: null,
          isBot: true,
          botDifficulty: params.difficulty,
          botTakeoverActive: false,
          isConnected: true,
        },
      ],
      seats: [...room.state.seats, null],
    };
    room.version++;
    return { playerId };
  }

  async removeBotPlayer(
    roomId: string,
    botPlayerId: string
  ): Promise<{ removed: boolean }> {
    const room = this.rooms.get(roomId)!;
    room.state = {
      ...room.state,
      players: room.state.players.filter((p) => p.id !== botPlayerId),
      seats: room.state.seats.filter((s) => s !== botPlayerId),
    };
    room.version++;
    return { removed: true };
  }

  async setTemporaryBotTakeover(params: {
    roomId: string;
    playerId: string;
    active: boolean;
    difficulty?: BotDifficulty;
  }): Promise<void> {
    const room = this.rooms.get(params.roomId)!;
    room.state = {
      ...room.state,
      players: room.state.players.map((p) =>
        p.id === params.playerId
          ? {
              ...p,
              botTakeoverActive: params.active,
              isConnected: !params.active,
              botDifficulty: params.difficulty ?? p.botDifficulty ?? "normal",
            }
          : p
      ),
    };
    room.version++;
  }

  async markPlayerConnected(roomId: string, userId: string): Promise<void> {
    const room = this.rooms.get(roomId)!;
    const pid = room.playerIdByUserId.get(userId);
    if (!pid) return;
    room.state = {
      ...room.state,
      players: room.state.players.map((p) =>
        p.id === pid
          ? { ...p, isConnected: true, botTakeoverActive: false }
          : p
      ),
    };
  }

  async recordHeartbeat(roomId: string, userId: string): Promise<void> {
    const room = this.rooms.get(roomId)!;
    const pid = room.playerIdByUserId.get(userId);
    if (!pid) return;
    room.state = {
      ...room.state,
      players: room.state.players.map((p) =>
        p.id === pid
          ? { ...p, isConnected: true, lastSeenAt: new Date().toISOString() }
          : p
      ),
    };
  }

  async reconnectPlayerAtomic(params: { roomId: string; userId: string }) {
    const room = this.rooms.get(params.roomId)!;
    const pid = room.playerIdByUserId.get(params.userId);
    if (!pid) throw new RepositoryError("FORBIDDEN", "Not in room.", 403);
    const target = room.state.players.find((p) => p.id === pid)!;
    const wasTakeoverActive = Boolean(target.botTakeoverActive);
    room.state = {
      ...room.state,
      players: room.state.players.map((p) =>
        p.id === pid
          ? {
              ...p,
              isConnected: true,
              botTakeoverActive: false,
              lastSeenAt: new Date().toISOString(),
            }
          : p
      ),
    };
    if (wasTakeoverActive) room.version++;
    return { playerId: pid, version: room.version, wasTakeoverActive };
  }

  async listActiveGameRoomIds(): Promise<string[]> {
    return Array.from(this.rooms.values())
      .filter((r) =>
        ["leader_election", "bidding", "playing"].includes(r.state.phase)
      )
      .map((r) => r.roomId);
  }

  async loadGameContext(roomId: string): Promise<LoadedGameContext | null> {
    return this.rooms.get(roomId) ?? null;
  }

  async selectSeatAtomic(params: {
    roomId: string;
    userId: string;
    seatIndex: number;
    expectedVersion: number;
    idempotencyKey: string;
  }) {
    const room = this.rooms.get(params.roomId)!;
    if (room.version !== params.expectedVersion) {
      throw new RepositoryError("VERSION_CONFLICT", "Conflict", 409);
    }
    const playerId = room.playerIdByUserId.get(params.userId)!;
    room.state = {
      ...room.state,
      seats: room.state.seats.map((s, idx) =>
        idx === params.seatIndex ? playerId : s === playerId ? null : s
      ),
      players: room.state.players.map((p) =>
        p.id === playerId ? { ...p, seatIndex: params.seatIndex } : p
      ),
    };
    room.version++;
    return { playerId, seatIndex: params.seatIndex, version: room.version };
  }

  async commitStateTransition(params: {
    context: LoadedGameContext;
    nextState: GameState;
    userId: string | null;
    actionType: string;
    expectedVersion: number;
    idempotencyKey: string;
    responsePayload: Record<string, unknown>;
  }) {
    const cached = this.idempotency.get(params.idempotencyKey);
    if (cached) {
      return {
        duplicate: true,
        version: Number(cached["version"]),
        payload: cached,
      };
    }

    const room = this.rooms.get(params.context.roomId)!;
    if (room.version !== params.expectedVersion) {
      throw new RepositoryError("VERSION_CONFLICT", "Conflict", 409);
    }
    room.state = params.nextState;
    room.version++;
    const payload = { ...params.responsePayload, version: room.version };
    this.idempotency.set(params.idempotencyKey, payload);
    return { duplicate: false, version: room.version, payload };
  }

  async getIdempotentResponse(key: string) {
    return this.idempotency.get(key) ?? null;
  }
}

describe("Phase 6 AI Bot Players — Permanent Bots & Temporary Takeover", () => {
  it("runs a complete 13-round game with permanent bots across Easy, Normal, and Hard difficulties", async () => {
    const repo = new InMemoryBotRepo();
    const rng = createSeededRng(2026);
    const service = new GameService(repo, rng);
    const orchestrator = new BotOrchestrator(repo, rng);

    const room = await repo.createRoom({
      hostUserId: "u-host",
      displayName: "Host Human",
      teamCount: 2,
    });
    const b2 = await repo.addBotPlayer({
      roomId: room.roomId,
      botName: "Bot Easy",
      difficulty: "easy",
    });
    const b3 = await repo.addBotPlayer({
      roomId: room.roomId,
      botName: "Bot Normal",
      difficulty: "normal",
    });
    const b4 = await repo.addBotPlayer({
      roomId: room.roomId,
      botName: "Bot Hard",
      difficulty: "hard",
    });

    // Convert host seat into a permanent bot-controlled match for full bot-only 13-round run
    await repo.setTemporaryBotTakeover({
      roomId: room.roomId,
      playerId: room.playerId,
      active: true,
      difficulty: "hard",
    });

    const ctx = (await repo.loadGameContext(room.roomId))!;
    const [tA, tB] = ctx.state.teams;
    let ver = ctx.version;

    // Assign mixed teams & valid alternating seats
    for (const [pid, tid, seat] of [
      [room.playerId, tA!.id, 0],
      [b3.playerId, tB!.id, 1],
      [b2.playerId, tA!.id, 2],
      [b4.playerId, tB!.id, 3],
    ] as const) {
      ver = (
        await service.assignTeam({
          roomId: room.roomId,
          actorUserId: "u-host",
          targetPlayerId: pid,
          teamId: tid,
          expectedVersion: ver,
          idempotencyKey: crypto.randomUUID(),
        })
      ).version;

      if (pid === room.playerId) {
        ver = (
          await service.selectSeat({
            roomId: room.roomId,
            userId: "u-host",
            seatIndex: seat,
            expectedVersion: ver,
            idempotencyKey: crypto.randomUUID(),
          })
        ).version;
      } else {
        ver = (
          await service.selectSeat({
            roomId: room.roomId,
            userId: "u-host",
            targetPlayerId: pid,
            seatIndex: seat,
            expectedVersion: ver,
            idempotencyKey: crypto.randomUUID(),
          })
        ).version;
      }
    }

    await service.startGame({
      roomId: room.roomId,
      userId: "u-host",
      expectedVersion: ver,
      idempotencyKey: crypto.randomUUID(),
    });

    // Advance all 13 rounds purely via BotOrchestrator
    let safety = 0;
    while (safety < 50) {
      const res = await orchestrator.advanceBotsForRoom(room.roomId, 30);
      if (res.finalPhase === "completed") break;
      safety++;
    }

    const finalCtx = (await repo.loadGameContext(room.roomId))!;
    expect(finalCtx.state.phase).toBe("completed");
    expect(finalCtx.state.completedRounds).toHaveLength(13);
    expect(finalCtx.state.winnerTeamIds.length).toBeGreaterThanOrEqual(1);
  });

  it("supports temporary bot takeover on human disconnect and restores human control on reconnect", async () => {
    const repo = new InMemoryBotRepo();
    const rng = createSeededRng(999);
    const service = new GameService(repo, rng);
    const orchestrator = new BotOrchestrator(repo, rng);

    const room = await repo.createRoom({
      hostUserId: "u1",
      displayName: "Alice",
      teamCount: 2,
      config: { disconnectPolicy: "temporary_bot_takeover" },
    });
    const j2 = await repo.joinRoom("u2", "Bob", room.roomCode);
    const b3 = await repo.addBotPlayer({
      roomId: room.roomId,
      botName: "Bot C",
      difficulty: "normal",
    });
    const b4 = await repo.addBotPlayer({
      roomId: room.roomId,
      botName: "Bot D",
      difficulty: "hard",
    });

    const ctx = (await repo.loadGameContext(room.roomId))!;
    const [tA, tB] = ctx.state.teams;
    let ver = ctx.version;

    // Mixed human+bot teams: (u1 + b3) vs (u2 + b4)
    ver = (await service.assignTeam({ roomId: room.roomId, actorUserId: "u1", teamId: tA!.id, expectedVersion: ver, idempotencyKey: crypto.randomUUID() })).version;
    ver = (await service.assignTeam({ roomId: room.roomId, actorUserId: "u2", teamId: tB!.id, expectedVersion: ver, idempotencyKey: crypto.randomUUID() })).version;
    ver = (await service.assignTeam({ roomId: room.roomId, actorUserId: "u1", targetPlayerId: b3.playerId, teamId: tA!.id, expectedVersion: ver, idempotencyKey: crypto.randomUUID() })).version;
    ver = (await service.assignTeam({ roomId: room.roomId, actorUserId: "u1", targetPlayerId: b4.playerId, teamId: tB!.id, expectedVersion: ver, idempotencyKey: crypto.randomUUID() })).version;

    ver = (await service.selectSeat({ roomId: room.roomId, userId: "u1", seatIndex: 0, expectedVersion: ver, idempotencyKey: crypto.randomUUID() })).version;
    ver = (await service.selectSeat({ roomId: room.roomId, userId: "u2", seatIndex: 1, expectedVersion: ver, idempotencyKey: crypto.randomUUID() })).version;
    ver = (await service.selectSeat({ roomId: room.roomId, userId: "u1", targetPlayerId: b3.playerId, seatIndex: 2, expectedVersion: ver, idempotencyKey: crypto.randomUUID() })).version;
    ver = (await service.selectSeat({ roomId: room.roomId, userId: "u1", targetPlayerId: b4.playerId, seatIndex: 3, expectedVersion: ver, idempotencyKey: crypto.randomUUID() })).version;

    ver = (await service.startGame({ roomId: room.roomId, userId: "u1", expectedVersion: ver, idempotencyKey: crypto.randomUUID() })).version;

    // Bots vote first; humans vote
    await orchestrator.advanceBotsForRoom(room.roomId);
    let cur = (await repo.loadGameContext(room.roomId))!;
    ver = cur.version;
    ver = (await service.voteLeader({ roomId: room.roomId, userId: "u1", candidatePlayerId: room.playerId, expectedVersion: ver, idempotencyKey: crypto.randomUUID() })).version;
    await service.voteLeader({ roomId: room.roomId, userId: "u2", candidatePlayerId: j2.playerId, expectedVersion: ver, idempotencyKey: crypto.randomUUID() });

    // Disconnect u2 -> temporary bot takeover allows game to advance past u2's turn
    await repo.setTemporaryBotTakeover({
      roomId: room.roomId,
      playerId: j2.playerId,
      active: true,
      difficulty: "normal",
    });

    await orchestrator.advanceBotsForRoom(room.roomId, 10);

    // Reconnect u2 via POST reconnect -> botTakeoverActive clears and u2 keeps identity, seat, team, and score
    const recovered = await service.reconnectPlayer(room.roomId, "u2");
    const u2Player = recovered.publicState.players.find((p) => p.id === j2.playerId)!;
    expect(u2Player.botTakeoverActive).toBe(false);
    expect(u2Player.seatIndex).toBe(1);
    expect(u2Player.teamId).toBe(tB!.id);
  });

  it("ensures Normal/Hard bots avoid overtaking winning teammates and always pick legal cards", () => {
    const rng = createSeededRng(77);
    const card = (rank: Card["rank"], suit: Card["suit"]): Card => ({
      id: `d1-${suit}-${rank}`,
      suit,
      rank,
      deckNumber: 1,
    });

    const plays: TrickPlay[] = [
      { playOrder: 0, playerId: "p1", teamId: "t1", seatIndex: 0, card: card("A", "hearts") },
      { playOrder: 1, playerId: "p2", teamId: "t2", seatIndex: 1, card: card("2", "hearts") },
    ];

    const botHand = [card("K", "hearts"), card("3", "hearts"), card("A", "spades")];
    const chosen = chooseBotCard({
      botPlayerId: "p3",
      botHand,
      difficulty: "hard",
      rng,
      publicContext: {
        players: [
          { id: "p1", name: "P1", teamId: "t1", seatIndex: 0 },
          { id: "p2", name: "P2", teamId: "t2", seatIndex: 1 },
          { id: "p3", name: "P3", teamId: "t1", seatIndex: 2 },
        ],
        teams: [
          { id: "t1", name: "Team A", teamIndex: 0, leaderPlayerId: "p1", cumulativeScore: 0 },
          { id: "t2", name: "Team B", teamIndex: 1, leaderPlayerId: "p2", cumulativeScore: 0 },
        ],
        seats: ["p1", "p2", "p3"],
        currentRoundNumber: 3,
        currentRound: {
          roundNumber: 3,
          deckCount: 1,
          bids: {
            t1: { teamId: "t1", bidOrderIndex: 0, bidAmount: 2, submittedByPlayerId: "p1" },
            t2: { teamId: "t2", bidOrderIndex: 1, bidAmount: 1, submittedByPlayerId: "p2" },
          },
          tricks: [
            {
              trickNumber: 1,
              startingSeatIndex: 0,
              currentTurnSeatIndex: 2,
              leadingSuit: "hearts",
              plays,
              winnerPlayerId: null,
              winnerTeamId: null,
              status: "in_progress",
            },
          ],
          currentTrickIndex: 0,
          teamTricksWon: { t1: 0, t2: 0 },
        },
      },
    });

    // Teammate p1 is winning with A♥ -> Hard bot p3 must follow suit with lowest heart (3♥), not K♥ or A♠
    expect(getLegalCards(botHand, "hearts")).toContainEqual(chosen);
    expect(chosen.rank).toBe("3");
    expect(chosen.suit).toBe("hearts");

    // Verify bidding stays within [0, roundNumber]
    const bid = chooseBotBid({
      botPlayerId: "p1",
      botHand,
      difficulty: "normal",
      rng,
      publicContext: {
        players: [
          { id: "p1", name: "P1", teamId: "t1", seatIndex: 0 },
          { id: "p2", name: "P2", teamId: "t2", seatIndex: 1 },
        ],
        teams: [
          { id: "t1", name: "Team A", teamIndex: 0, leaderPlayerId: "p1", cumulativeScore: 0 },
          { id: "t2", name: "Team B", teamIndex: 1, leaderPlayerId: "p2", cumulativeScore: 0 },
        ],
        seats: ["p1", "p2"],
        currentRoundNumber: 3,
        currentRound: {
          roundNumber: 3,
          deckCount: 1,
          bids: {},
          tricks: [],
          currentTrickIndex: 0,
          teamTricksWon: { t1: 0, t2: 0 },
        },
      },
    });
    expect(bid).toBeGreaterThanOrEqual(0);
    expect(bid).toBeLessThanOrEqual(3);
  });
});
