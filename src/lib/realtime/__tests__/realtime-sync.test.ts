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
} from "@/server/game-repository";
import { GameService } from "@/server/game-service";
import type {
  PublicGameView,
  RealtimeBroadcaster,
} from "@/server/realtime-broadcaster";
import type { PrivateHandEvent, PublicRoomEvent } from "../types";
import {
  applyAuthoritativeRecovery,
  applyPrivateHandRealtimeEvent,
  applyPublicRealtimeEvent,
  createInitialSyncState,
} from "../version-sync";

class SpyRealtimeBroadcaster implements RealtimeBroadcaster {
  public publicEvents: Array<{
    event: PublicRoomEvent;
    publicState: PublicGameView;
  }> = [];
  public privateEvents: PrivateHandEvent[] = [];

  async broadcastPublicEvent(
    event: PublicRoomEvent,
    publicState: PublicGameView
  ): Promise<void> {
    this.publicEvents.push({ event, publicState });
  }

  async sendPrivateHand(event: PrivateHandEvent): Promise<void> {
    this.privateEvents.push(event);
  }
}

class InMemorySyncRepo implements GameRepository {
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
    const roomCode = `SYNC${this.seq}`;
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
      state,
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
        { id: playerId, name: displayName, teamId: null, seatIndex: null },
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

  async addBotPlayer(): Promise<{ playerId: string }> {
    return { playerId: "bot-noop" };
  }
  async removeBotPlayer(): Promise<{ removed: boolean }> {
    return { removed: true };
  }
  async setTemporaryBotTakeover(): Promise<void> {}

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
    userId: string;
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

  async markPlayerConnected(): Promise<void> {}
  async recordHeartbeat(): Promise<void> {}
  async reconnectPlayerAtomic(params: { roomId: string; userId: string }) {
    const room = this.rooms.get(params.roomId)!;
    const pid = room.playerIdByUserId.get(params.userId)!;
    return { playerId: pid, version: room.version, wasTakeoverActive: false };
  }
  async listActiveGameRoomIds(): Promise<string[]> {
    return Array.from(this.rooms.keys());
  }
  async getIdempotentResponse(key: string) {
    return this.idempotency.get(key) ?? null;
  }
}

describe("Phase 3 Realtime Synchronization, Version Control & Isolation", () => {
  it("broadcasts public events without leaking private hands and isolates private hand events per user", async () => {
    const repo = new InMemorySyncRepo();
    const broadcaster = new SpyRealtimeBroadcaster();
    const service = new GameService(repo, createSeededRng(555), broadcaster);

    const room = await repo.createRoom({
      hostUserId: "u1",
      displayName: "P1",
      teamCount: 2,
    });
    await repo.joinRoom("u2", "P2", room.roomCode);
    await repo.joinRoom("u3", "P3", room.roomCode);
    await repo.joinRoom("u4", "P4", room.roomCode);

    const ctx = (await repo.loadGameContext(room.roomId))!;
    const [tA, tB] = ctx.state.teams;
    let ver = ctx.version;

    // Assign teams and valid alternating seats
    for (const [uid, tid, seat] of [
      ["u1", tA!.id, 0],
      ["u3", tB!.id, 1],
      ["u2", tA!.id, 2],
      ["u4", tB!.id, 3],
    ] as const) {
      ver = (
        await service.assignTeam({
          roomId: room.roomId,
          actorUserId: uid,
          teamId: tid,
          expectedVersion: ver,
          idempotencyKey: crypto.randomUUID(),
        })
      ).version;
      ver = (
        await service.selectSeat({
          roomId: room.roomId,
          userId: uid,
          seatIndex: seat,
          expectedVersion: ver,
          idempotencyKey: crypto.randomUUID(),
        })
      ).version;
    }

    ver = (
      await service.startGame({
        roomId: room.roomId,
        userId: "u1",
        expectedVersion: ver,
        idempotencyKey: crypto.randomUUID(),
      })
    ).version;

    // All vote -> triggers round_dealt + 4 private hand events
    const stateAfterStart = await service.getPublicState(room.roomId, "u1");
    for (const p of stateAfterStart.publicState.players) {
      const teammate = stateAfterStart.publicState.players.find(
        (m) => m.teamId === p.teamId
      )!;
      const uid = (await repo.loadGameContext(room.roomId))!.userIdByPlayerId.get(
        p.id
      )!;
      ver = (
        await service.voteLeader({
          roomId: room.roomId,
          userId: uid,
          candidatePlayerId: teammate.id,
          expectedVersion: ver,
          idempotencyKey: crypto.randomUUID(),
        })
      ).version;
    }

    // Verify zero private hands leaked in any public event
    for (const { publicState } of broadcaster.publicEvents) {
      const serialized = JSON.stringify(publicState);
      expect(serialized).not.toContain('"hands"');
    }

    // Verify 4 separate private hand events (1 per user)
    expect(broadcaster.privateEvents).toHaveLength(4);
    const recipientUsers = new Set(broadcaster.privateEvents.map((e) => e.userId));
    expect(recipientUsers).toEqual(new Set(["u1", "u2", "u3", "u4"]));

    // Client u1 syncs from initial recovery and applies live bid + card play events
    let u1Sync = createInitialSyncState();
    const initPub = await service.getPublicState(room.roomId, "u1");
    const initHand = await service.getPrivateHand(room.roomId, "u1");
    u1Sync = applyAuthoritativeRecovery(u1Sync, {
      version: initPub.version,
      publicState: initPub.publicState,
      privateHand: initHand.hand,
    });
    expect(u1Sync.version).toBe(ver);
    expect(u1Sync.privateHand).toHaveLength(1);

    // Verify cross-user private hand event is ignored by u1
    const u2PrivateEvent = broadcaster.privateEvents.find((e) => e.userId === "u2")!;
    const afterWrongPrivate = applyPrivateHandRealtimeEvent(
      u1Sync,
      u2PrivateEvent,
      "u1"
    );
    expect(afterWrongPrivate.privateHand).toEqual(u1Sync.privateHand);

    // Submit bids and verify client applies sequential version updates
    const prevEventCount = broadcaster.publicEvents.length;
    for (const tid of initPub.publicState.currentRound!.biddingTeamOrder) {
      const team = initPub.publicState.teams.find((t) => t.id === tid)!;
      const leaderUid = (await repo.loadGameContext(room.roomId))!.userIdByPlayerId.get(
        team.leaderPlayerId!
      )!;
      ver = (
        await service.submitBid({
          roomId: room.roomId,
          userId: leaderUid,
          teamId: tid,
          bidAmount: 1,
          expectedVersion: ver,
          idempotencyKey: crypto.randomUUID(),
        })
      ).version;
    }

    const bidEvents = broadcaster.publicEvents.slice(prevEventCount);
    expect(bidEvents).toHaveLength(2);

    const bid1Outcome = applyPublicRealtimeEvent(
      u1Sync,
      bidEvents[0]!.event,
      bidEvents[0]!.publicState
    );
    expect(bid1Outcome.kind).toBe("applied");
    if (bid1Outcome.kind === "applied") {
      u1Sync = bid1Outcome.state;
    }

    // Duplicate event is ignored
    const dupOutcome = applyPublicRealtimeEvent(
      u1Sync,
      bidEvents[0]!.event,
      bidEvents[0]!.publicState
    );
    expect(dupOutcome.kind).toBe("ignored_stale");

    // Version gap (skipping bid 2 and jumping to a card play) triggers resync_required
    const activeRound = (await service.getPublicState(room.roomId, "u1")).publicState
      .currentRound!;
    const trick = activeRound.tricks[0]!;
    const turnPid = (await repo.loadGameContext(room.roomId))!.state.seats[
      trick.currentTurnSeatIndex
    ]!;
    const turnUid = (await repo.loadGameContext(room.roomId))!.userIdByPlayerId.get(
      turnPid
    )!;
    const turnHand = (await service.getPrivateHand(room.roomId, turnUid)).hand;
    const legal = getLegalCards(turnHand, trick.leadingSuit);

    ver = (
      await service.playCard({
        roomId: room.roomId,
        userId: turnUid,
        card: legal[0]!,
        expectedVersion: ver,
        idempotencyKey: crypto.randomUUID(),
      })
    ).version;

    const latestPlayEvent =
      broadcaster.publicEvents[broadcaster.publicEvents.length - 1]!;
    const gapOutcome = applyPublicRealtimeEvent(
      u1Sync,
      latestPlayEvent.event,
      latestPlayEvent.publicState
    );
    expect(gapOutcome.kind).toBe("resync_required");

    // Authoritative recovery restores exact state & private hand after reconnection
    const recoveredPub = await service.getPublicState(room.roomId, "u1");
    const recoveredHand = await service.getPrivateHand(room.roomId, "u1");
    u1Sync = applyAuthoritativeRecovery(u1Sync, {
      version: recoveredPub.version,
      publicState: recoveredPub.publicState,
      privateHand: recoveredHand.hand,
    });
    expect(u1Sync.version).toBe(ver);
    expect(u1Sync.publicState?.phase).toBe("playing");
  });
});
