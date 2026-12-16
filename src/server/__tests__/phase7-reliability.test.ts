import { describe, expect, it } from "vitest";
import {
  DEFAULT_ENGINE_CONFIG,
  createGameState,
  type BotDifficulty,
  type GameState,
} from "@/engine";
import { createSeededRng } from "@/engine/__tests__/test-helpers";
import { GET as cronBotsHandler } from "@/app/api/cron/bots/route";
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

class Phase7InMemoryRepo implements GameRepository {
  public rooms = new Map<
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
    const roomCode = `P7${String(this.seq).padStart(4, "0")}`;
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
          lastSeenAt: new Date(1000).toISOString(),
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
          lastSeenAt: new Date(1000).toISOString(),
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
  }) {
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
  async removeBotPlayer(): Promise<{ removed: boolean }> {
    return { removed: true };
  }
  async setTemporaryBotTakeover(params: {
    roomId: string;
    playerId: string;
    active: boolean;
    difficulty?: BotDifficulty;
  }) {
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
  async markPlayerConnected(): Promise<void> {}
  async recordHeartbeat(roomId: string, userId: string): Promise<void> {
    const room = this.rooms.get(roomId)!;
    const pid = room.playerIdByUserId.get(userId)!;
    room.state = {
      ...room.state,
      players: room.state.players.map((p) =>
        p.id === pid ? { ...p, lastSeenAt: new Date(5000).toISOString() } : p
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
    const pid = room.playerIdByUserId.get(params.userId)!;
    room.state = {
      ...room.state,
      seats: room.state.seats.map((s, idx) =>
        idx === params.seatIndex ? pid : s === pid ? null : s
      ),
      players: room.state.players.map((p) =>
        p.id === pid ? { ...p, seatIndex: params.seatIndex } : p
      ),
    };
    room.version++;
    return { playerId: pid, seatIndex: params.seatIndex, version: room.version };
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

describe("Phase 7 Reliability: Read-only GET, Atomic Reconnect, 20s Timeout & Cron Auth", () => {
  it("keeps GET state strictly read-only, transfers control atomically on POST reconnect, and enforces 20s timeout", async () => {
    const repo = new Phase7InMemoryRepo();
    const rng = createSeededRng(808);
    const service = new GameService(repo, rng);
    const orchestrator = new BotOrchestrator(repo, rng);

    const room = await repo.createRoom({
      hostUserId: "u1",
      displayName: "Alice",
      teamCount: 2,
      config: {
        disconnectPolicy: "temporary_bot_takeover",
        disconnectGracePeriodSeconds: 20,
      },
    });
    const j2 = await repo.joinRoom("u2", "Bob", room.roomCode);
    const b3 = await repo.addBotPlayer({ roomId: room.roomId, botName: "Bot 3", difficulty: "normal" });
    const b4 = await repo.addBotPlayer({ roomId: room.roomId, botName: "Bot 4", difficulty: "normal" });

    const ctx = (await repo.loadGameContext(room.roomId))!;
    const [tA, tB] = ctx.state.teams;
    let ver = ctx.version;

    ver = (await service.assignTeam({ roomId: room.roomId, actorUserId: "u1", teamId: tA!.id, expectedVersion: ver, idempotencyKey: crypto.randomUUID() })).version;
    ver = (await service.assignTeam({ roomId: room.roomId, actorUserId: "u2", teamId: tB!.id, expectedVersion: ver, idempotencyKey: crypto.randomUUID() })).version;
    ver = (await service.assignTeam({ roomId: room.roomId, actorUserId: "u1", targetPlayerId: b3.playerId, teamId: tA!.id, expectedVersion: ver, idempotencyKey: crypto.randomUUID() })).version;
    ver = (await service.assignTeam({ roomId: room.roomId, actorUserId: "u1", targetPlayerId: b4.playerId, teamId: tB!.id, expectedVersion: ver, idempotencyKey: crypto.randomUUID() })).version;

    ver = (await service.selectSeat({ roomId: room.roomId, userId: "u1", seatIndex: 0, expectedVersion: ver, idempotencyKey: crypto.randomUUID() })).version;
    ver = (await service.selectSeat({ roomId: room.roomId, userId: "u2", seatIndex: 1, expectedVersion: ver, idempotencyKey: crypto.randomUUID() })).version;
    ver = (await service.selectSeat({ roomId: room.roomId, userId: "u1", targetPlayerId: b3.playerId, seatIndex: 2, expectedVersion: ver, idempotencyKey: crypto.randomUUID() })).version;
    ver = (await service.selectSeat({ roomId: room.roomId, userId: "u1", targetPlayerId: b4.playerId, seatIndex: 3, expectedVersion: ver, idempotencyKey: crypto.randomUUID() })).version;

    await service.startGame({ roomId: room.roomId, userId: "u1", expectedVersion: ver, idempotencyKey: crypto.randomUUID() });

    // Sweep at 19s (lastSeenAt was 1000ms -> now = 19_000ms) => NO takeover yet
    const earlySweep = await orchestrator.sweepDisconnectedPlayers(room.roomId, 19_000);
    expect(earlySweep.takeoversActivated).toBe(0);

    // u1 sends heartbeat at 5000ms; u2 stays silent
    await service.recordHeartbeat(room.roomId, "u1");

    // Sweep at 21_500ms => u2 (lastSeen=1000ms, 20.5s elapsed) enters takeover; u1 (lastSeen=5000ms, 16.5s elapsed) does NOT
    const activeSweep = await orchestrator.sweepDisconnectedPlayers(room.roomId, 21_500);
    expect(activeSweep.takeoversActivated).toBe(1);

    // Repeated sweep does NOT create duplicate takeover
    const repeatSweep = await orchestrator.sweepDisconnectedPlayers(room.roomId, 22_000);
    expect(repeatSweep.takeoversActivated).toBe(0);

    // GET state is strictly read-only: u2 remains in botTakeoverActive = true
    const readOnly = await service.getPublicState(room.roomId, "u2");
    expect(
      readOnly.publicState.players.find((p) => p.id === j2.playerId)!.botTakeoverActive
    ).toBe(true);

    // POST reconnect atomically clears botTakeoverActive and bumps version
    const versionBeforeReconnect = readOnly.version;
    const reconnected = await service.reconnectPlayer(room.roomId, "u2");
    expect(reconnected.wasTakeoverActive).toBe(true);
    expect(reconnected.version).toBe(versionBeforeReconnect + 1);
    expect(
      reconnected.publicState.players.find((p) => p.id === j2.playerId)!.botTakeoverActive
    ).toBe(false);

    // Non-member rejected on reconnect
    await expect(service.reconnectPlayer(room.roomId, "intruder")).rejects.toMatchObject({
      code: "FORBIDDEN",
      status: 403,
    });
  });

  it("rejects unauthorized requests to GET /api/cron/bots", async () => {
    const req = new Request("http://localhost:3000/api/cron/bots");
    const res = await cronBotsHandler(req);
    expect(res.status).toBe(401);
  });
});
