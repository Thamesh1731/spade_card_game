import { describe, expect, it } from "vitest";
import {
  DEFAULT_ENGINE_CONFIG,
  createGameState,
  getLegalCards,
  type GameState,
} from "@/engine";
import { createSeededRng } from "@/engine/__tests__/test-helpers";
import {
  RepositoryError,
  type CreateRoomInput,
  type CreateRoomOutput,
  type GameRepository,
  type JoinRoomOutput,
  type LoadedGameContext,
} from "../game-repository";
import { GameService } from "../game-service";

class InMemoryGameRepository implements GameRepository {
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
  private roomIdByCode = new Map<string, string>();
  private idempotency = new Map<string, Record<string, unknown>>();
  private seq = 1;

  async ensureProfile(): Promise<void> {}

  async createRoom(input: CreateRoomInput): Promise<CreateRoomOutput> {
    const roomId = `room-${this.seq}`;
    const gameId = `game-${this.seq}`;
    const playerId = `player-${this.seq}`;
    const roomCode = `RM${String(this.seq).padStart(4, "0")}`;
    this.seq++;

    const teams = Array.from({ length: input.teamCount }, (_, i) => ({
      id: `team-${roomId}-${i}`,
      name: `Team ${String.fromCharCode(65 + i)}`,
    }));

    const state = createGameState({
      players: [{ id: playerId, name: input.displayName }],
      teams,
      config: { ...DEFAULT_ENGINE_CONFIG, ...input.config },
    });

    const userIdByPlayerId = new Map([[playerId, input.hostUserId]]);
    const playerIdByUserId = new Map([[input.hostUserId, playerId]]);

    this.rooms.set(roomId, {
      roomId,
      roomCode,
      hostUserId: input.hostUserId,
      roomStatus: "lobby",
      gameId,
      version: 1,
      state,
      userIdByPlayerId,
      playerIdByUserId,
    });
    this.roomIdByCode.set(roomCode, roomId);

    return { roomId, roomCode, gameId, playerId };
  }

  async joinRoom(
    userId: string,
    displayName: string,
    roomCode: string
  ): Promise<JoinRoomOutput> {
    const roomId = this.roomIdByCode.get(roomCode.toUpperCase());
    if (!roomId) {
      throw new RepositoryError("ROOM_NOT_FOUND", "Room code not found.", 404);
    }
    const room = this.rooms.get(roomId)!;
    const existingPid = room.playerIdByUserId.get(userId);
    if (existingPid) {
      return {
        roomId,
        roomCode: room.roomCode,
        gameId: room.gameId,
        playerId: existingPid,
        alreadyJoined: true,
      };
    }
    if (room.roomStatus !== "lobby") {
      throw new RepositoryError("ROOM_ALREADY_STARTED", "Game already started.", 409);
    }

    const playerId = `player-${this.seq++}`;
    room.userIdByPlayerId.set(playerId, userId);
    room.playerIdByUserId.set(userId, playerId);
    room.state = {
      ...room.state,
      players: [
        ...room.state.players,
        { id: playerId, name: displayName, teamId: null, seatIndex: null },
      ],
      seats: [...room.state.seats, null],
    };

    return {
      roomId,
      roomCode: room.roomCode,
      gameId: room.gameId,
      playerId,
      alreadyJoined: false,
    };
  }

  async leaveRoom(userId: string, roomId: string): Promise<{ left: boolean }> {
    const room = this.rooms.get(roomId);
    if (!room) throw new RepositoryError("ROOM_NOT_FOUND", "Room not found.", 404);
    if (room.roomStatus !== "lobby") {
      throw new RepositoryError("GAME_IN_PROGRESS", "Cannot leave mid-game.", 409);
    }
    const pid = room.playerIdByUserId.get(userId);
    if (pid) {
      room.playerIdByUserId.delete(userId);
      room.userIdByPlayerId.delete(pid);
      room.state = {
        ...room.state,
        players: room.state.players.filter((p) => p.id !== pid),
        seats: room.state.seats.filter((s) => s !== pid),
      };
    }
    return { left: true };
  }

  async loadGameContext(roomId: string): Promise<LoadedGameContext | null> {
    const room = this.rooms.get(roomId);
    if (!room) return null;
    return { ...room };
  }

  async selectSeatAtomic(params: {
    roomId: string;
    userId: string;
    seatIndex: number;
    expectedVersion: number;
    idempotencyKey: string;
  }) {
    const cached = this.idempotency.get(params.idempotencyKey);
    if (cached) {
      return cached as { playerId: string; seatIndex: number; version: number };
    }

    const room = this.rooms.get(params.roomId);
    if (!room) throw new RepositoryError("ROOM_NOT_FOUND", "Room not found.", 404);
    if (room.version !== params.expectedVersion) {
      throw new RepositoryError("VERSION_CONFLICT", "Version conflict.", 409);
    }
    const playerId = room.playerIdByUserId.get(params.userId);
    if (!playerId) throw new RepositoryError("FORBIDDEN", "Not in room.", 403);

    const occupant = room.state.seats[params.seatIndex];
    if (occupant !== null && occupant !== playerId) {
      throw new RepositoryError("SEAT_OCCUPIED", "Seat is occupied.", 409);
    }

    const nextSeats = room.state.seats.map((s, idx) =>
      idx === params.seatIndex ? playerId : s === playerId ? null : s
    );
    const nextPlayers = room.state.players.map((p) =>
      p.id === playerId ? { ...p, seatIndex: params.seatIndex } : p
    );

    room.state = { ...room.state, seats: nextSeats, players: nextPlayers };
    room.version += 1;

    const res = { playerId, seatIndex: params.seatIndex, version: room.version };
    this.idempotency.set(params.idempotencyKey, res);
    return res;
  }

  async commitStateTransition(params: {
    context: LoadedGameContext;
    nextState: GameState;
    userId: string;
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
      throw new RepositoryError("VERSION_CONFLICT", "Version conflict.", 409);
    }

    room.state = params.nextState;
    room.version += 1;
    room.roomStatus =
      params.nextState.phase === "completed"
        ? "completed"
        : params.nextState.phase === "team_setup"
          ? "lobby"
          : "in_progress";

    const finalPayload = { ...params.responsePayload, version: room.version };
    this.idempotency.set(params.idempotencyKey, finalPayload);

    return { duplicate: false, version: room.version, payload: finalPayload };
  }

  async markPlayerConnected(): Promise<void> {}
  async recordHeartbeat(): Promise<void> {}
  async reconnectPlayerAtomic(params: { roomId: string; userId: string }) {
    const room = this.rooms.get(params.roomId)!;
    const pid = room.playerIdByUserId.get(params.userId);
    if (!pid) throw new RepositoryError("FORBIDDEN", "Not in room.", 403);
    return { playerId: pid, version: room.version, wasTakeoverActive: false };
  }
  async listActiveGameRoomIds(): Promise<string[]> {
    return Array.from(this.rooms.keys());
  }

  async addBotPlayer(): Promise<{ playerId: string }> {
    return { playerId: "bot-noop" };
  }
  async removeBotPlayer(): Promise<{ removed: boolean }> {
    return { removed: true };
  }
  async setTemporaryBotTakeover(): Promise<void> {}

  async getIdempotentResponse(
    idempotencyKey: string
  ): Promise<Record<string, unknown> | null> {
    return this.idempotency.get(idempotencyKey) ?? null;
  }
}

describe("Phase 2 Authoritative Backend: Auth, Concurrency, Security & Recovery", () => {
  async function setupFourPlayerRoom() {
    const repo = new InMemoryGameRepository();
    const service = new GameService(repo, createSeededRng(777));

    const created = await service.getPublicState; // type check only
    void created;

    const room = await repo.createRoom({
      hostUserId: "u1",
      displayName: "Alice",
      teamCount: 2,
    });
    const j2 = await repo.joinRoom("u2", "Bob", room.roomCode);
    const j3 = await repo.joinRoom("u3", "Charlie", room.roomCode);
    const j4 = await repo.joinRoom("u4", "Dana", room.roomCode);

    return {
      repo,
      service,
      roomId: room.roomId,
      roomCode: room.roomCode,
      players: {
        u1: room.playerId,
        u2: j2.playerId,
        u3: j3.playerId,
        u4: j4.playerId,
      },
    };
  }

  it("rejects non-members from viewing state or private hands", async () => {
    const { service, roomId } = await setupFourPlayerRoom();
    await expect(service.getPublicState(roomId, "intruder")).rejects.toMatchObject({
      code: "FORBIDDEN",
      status: 403,
    });
    await expect(service.getPrivateHand(roomId, "intruder")).rejects.toMatchObject({
      code: "FORBIDDEN",
      status: 403,
    });
  });

  it("prevents duplicate/concurrent seat claims and enforces idempotency", async () => {
    const { service, roomId } = await setupFourPlayerRoom();

    // u1 claims seat 0 at version 1
    const s1 = await service.selectSeat({
      roomId,
      userId: "u1",
      seatIndex: 0,
      expectedVersion: 1,
      idempotencyKey: "11111111-1111-4111-8111-111111111111",
    });
    expect(s1.version).toBe(2);

    // Repeating same idempotencyKey returns cached result without error
    const s1Dup = await service.selectSeat({
      roomId,
      userId: "u1",
      seatIndex: 0,
      expectedVersion: 1,
      idempotencyKey: "11111111-1111-4111-8111-111111111111",
    });
    expect(s1Dup.version).toBe(2);

    // u2 racing with stale version 1 on an unoccupied seat gets VERSION_CONFLICT
    await expect(
      service.selectSeat({
        roomId,
        userId: "u2",
        seatIndex: 1,
        expectedVersion: 1,
        idempotencyKey: "22222222-2222-4222-8222-222222222222",
      })
    ).rejects.toMatchObject({ code: "VERSION_CONFLICT", status: 409 });

    // u2 with fresh version 2 cannot claim occupied seat 0
    await expect(
      service.selectSeat({
        roomId,
        userId: "u2",
        seatIndex: 0,
        expectedVersion: 2,
        idempotencyKey: "33333333-3333-4333-8333-333333333333",
      })
    ).rejects.toMatchObject({ code: "SEAT_OCCUPIED", status: 409 });
  });

  it("blocks invalid seating on start, isolates private hands, prevents illegal plays, and supports reconnection", async () => {
    const { repo, service, roomId, roomCode } = await setupFourPlayerRoom();
    const ctx = (await repo.loadGameContext(roomId))!;
    const [teamA, teamB] = ctx.state.teams;
    let ver = ctx.version;

    // Assign teams: u1 & u2 -> Team A; u3 & u4 -> Team B
    for (const [uid, tid] of [
      ["u1", teamA!.id],
      ["u2", teamA!.id],
      ["u3", teamB!.id],
      ["u4", teamB!.id],
    ] as const) {
      const res = await service.assignTeam({
        roomId,
        actorUserId: uid,
        teamId: tid,
        expectedVersion: ver,
        idempotencyKey: crypto.randomUUID(),
      });
      ver = res.version;
    }

    // Invalid adjacent seating: u1(A)=0, u2(A)=1, u3(B)=2, u4(B)=3
    for (const [uid, seat] of [
      ["u1", 0],
      ["u2", 1],
      ["u3", 2],
      ["u4", 3],
    ] as const) {
      const res = await service.selectSeat({
        roomId,
        userId: uid,
        seatIndex: seat,
        expectedVersion: ver,
        idempotencyKey: crypto.randomUUID(),
      });
      ver = res.version;
    }

    // Non-host cannot start
    await expect(
      service.startGame({
        roomId,
        userId: "u2",
        expectedVersion: ver,
        idempotencyKey: crypto.randomUUID(),
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

    // Host cannot start with adjacent teammates
    await expect(
      service.startGame({
        roomId,
        userId: "u1",
        expectedVersion: ver,
        idempotencyKey: crypto.randomUUID(),
      })
    ).rejects.toMatchObject({ code: "ADJACENT_TEAMMATES" });

    // Fix seating: u1(A)=0, u3(B)=1, u2(A)=2, u4(B)=3
    // Move u2 to temporary? Let's test via a fresh valid arrangement by moving u2->2?
    // Wait: seat 2 is u3, so move u3->1? Seat 1 is u2. In a 4-seat full lobby, swap via seat?
    // Let's verify leaveRoom + rejoin or test with a fresh room for clean valid start.
    // Wait: let's test leaveRoom in lobby!
    await repo.leaveRoom("u4", roomId);
    const reCtx = (await repo.loadGameContext(roomId))!;
    expect(reCtx.state.players).toHaveLength(3);
    const rejoin = await repo.joinRoom("u4", "Dana", roomCode);
    expect(rejoin.alreadyJoined).toBe(false);

    // Re-assign u4 to Team B and seat everyone validly:
    // Currently u1=0, u2=1, u3=2, u4=null.
    // Move u3 -> 3 (free!), u2 -> 2 (now free!), u4 -> 1 (now free!)
    ver = reCtx.version;
    ver = (
      await service.assignTeam({
        roomId,
        actorUserId: "u4",
        teamId: teamB!.id,
        expectedVersion: ver,
        idempotencyKey: crypto.randomUUID(),
      })
    ).version;
    ver = (
      await service.selectSeat({
        roomId,
        userId: "u3",
        seatIndex: 3,
        expectedVersion: ver,
        idempotencyKey: crypto.randomUUID(),
      })
    ).version;
    ver = (
      await service.selectSeat({
        roomId,
        userId: "u2",
        seatIndex: 2,
        expectedVersion: ver,
        idempotencyKey: crypto.randomUUID(),
      })
    ).version;
    ver = (
      await service.selectSeat({
        roomId,
        userId: "u4",
        seatIndex: 1,
        expectedVersion: ver,
        idempotencyKey: crypto.randomUUID(),
      })
    ).version;

    // Host starts game -> enters leader_election
    ver = (
      await service.startGame({
        roomId,
        userId: "u1",
        expectedVersion: ver,
        idempotencyKey: crypto.randomUUID(),
      })
    ).version;

    // Late joiner rejected after game started
    await expect(
      repo.joinRoom("u5", "Eve", roomCode)
    ).rejects.toMatchObject({ code: "ROOM_ALREADY_STARTED", status: 409 });

    // All 4 players vote for leader -> automatically runs dealer selection & starts Round 1
    const afterStart = await service.getPublicState(roomId, "u1");
    for (const p of afterStart.publicState.players) {
      const teammate = afterStart.publicState.players.find(
        (m) => m.teamId === p.teamId
      )!;
      const uid = (await repo.loadGameContext(roomId))!.userIdByPlayerId.get(p.id)!;
      ver = (
        await service.voteLeader({
          roomId,
          userId: uid,
          candidatePlayerId: teammate.id,
          expectedVersion: ver,
          idempotencyKey: crypto.randomUUID(),
        })
      ).version;
    }

    const biddingState = await service.getPublicState(roomId, "u1");
    expect(biddingState.publicState.phase).toBe("bidding");
    // Public state must NOT contain private hands
    expect(
      (biddingState.publicState.currentRound as Record<string, unknown>)["hands"]
    ).toBeUndefined();

    // Private hand isolation: each user gets only their own 1 card in Round 1
    const h1 = await service.getPrivateHand(roomId, "u1");
    const h2 = await service.getPrivateHand(roomId, "u2");
    expect(h1.hand).toHaveLength(1);
    expect(h2.hand).toHaveLength(1);
    expect(h1.hand[0]!.id).not.toBe(h2.hand[0]!.id);

    // Leaders submit bids in order
    const round = biddingState.publicState.currentRound!;
    for (const tid of round.biddingTeamOrder) {
      const team = biddingState.publicState.teams.find((t) => t.id === tid)!;
      const leaderUid = (await repo.loadGameContext(roomId))!.userIdByPlayerId.get(
        team.leaderPlayerId!
      )!;
      ver = (
        await service.submitBid({
          roomId,
          userId: leaderUid,
          teamId: tid,
          bidAmount: 1,
          expectedVersion: ver,
          idempotencyKey: crypto.randomUUID(),
        })
      ).version;
    }

    const playState = await service.getPublicState(roomId, "u1");
    expect(playState.publicState.phase).toBe("playing");

    // Out-of-turn player rejected
    const activeTrick =
      playState.publicState.currentRound!.tricks[
        playState.publicState.currentRound!.currentTrickIndex
      ]!;
    const turnPlayerId =
      playState.publicState.seats[activeTrick.currentTurnSeatIndex]!;
    const loaded = (await repo.loadGameContext(roomId))!;
    const turnUid = loaded.userIdByPlayerId.get(turnPlayerId)!;
    const wrongUid = ["u1", "u2", "u3", "u4"].find((u) => u !== turnUid)!;
    const wrongHand = await service.getPrivateHand(roomId, wrongUid);

    await expect(
      service.playCard({
        roomId,
        userId: wrongUid,
        card: wrongHand.hand[0]!,
        expectedVersion: ver,
        idempotencyKey: crypto.randomUUID(),
      })
    ).rejects.toMatchObject({ code: "OUT_OF_TURN" });

    // Correct player plays card with idempotency
    const turnHand = await service.getPrivateHand(roomId, turnUid);
    const legal = getLegalCards(turnHand.hand, activeTrick.leadingSuit);
    const playKey = crypto.randomUUID();
    const playRes = await service.playCard({
      roomId,
      userId: turnUid,
      card: legal[0]!,
      expectedVersion: ver,
      idempotencyKey: playKey,
    });
    expect(playRes.duplicate).toBe(false);
    ver = playRes.version;

    // Duplicate play with same idempotency key does not mutate twice
    const dupPlayRes = await service.playCard({
      roomId,
      userId: turnUid,
      card: legal[0]!,
      expectedVersion: ver - 1,
      idempotencyKey: playKey,
    });
    expect(dupPlayRes.duplicate).toBe(true);
    expect(dupPlayRes.version).toBe(ver);

    // Reconnection recovery: joinRoom(alreadyJoined) + getPublicState + getPrivateHand
    const reconnect = await repo.joinRoom("u2", "Bob", roomCode);
    expect(reconnect.alreadyJoined).toBe(true);
    const recoveredPublic = await service.getPublicState(roomId, "u2");
    expect(recoveredPublic.version).toBe(ver);
    expect(recoveredPublic.publicState.phase).toBe("playing");
  });
});
