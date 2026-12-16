import {
  DEFAULT_ENGINE_CONFIG,
  type BotDifficulty,
  type Card,
  type DealerDrawEntry,
  type EngineConfig,
  type GamePhase,
  type GameState,
  type LeaderVote,
  type Player,
  type Rank,
  type RoundState,
  type RoundTeamScore,
  type Suit,
  type Team,
  type TeamBid,
  type TrickPlay,
  type TrickState,
} from "@/engine";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { generateRoomCode } from "./rng";

export interface LoadedGameContext {
  readonly roomId: string;
  readonly roomCode: string;
  readonly hostUserId: string;
  readonly roomStatus: "lobby" | "in_progress" | "completed";
  readonly gameId: string;
  readonly version: number;
  readonly state: GameState;
  readonly userIdByPlayerId: ReadonlyMap<string, string>;
  readonly playerIdByUserId: ReadonlyMap<string, string>;
}

export interface CreateRoomInput {
  readonly hostUserId: string;
  readonly displayName: string;
  readonly teamCount: number;
  readonly config?: Partial<EngineConfig>;
}

export interface CreateRoomOutput {
  readonly roomId: string;
  readonly roomCode: string;
  readonly gameId: string;
  readonly playerId: string;
}

export interface JoinRoomOutput {
  readonly roomId: string;
  readonly roomCode: string;
  readonly gameId: string;
  readonly playerId: string;
  readonly alreadyJoined: boolean;
}

export interface GameRepository {
  ensureProfile(userId: string, displayName: string): Promise<void>;
  createRoom(input: CreateRoomInput): Promise<CreateRoomOutput>;
  joinRoom(
    userId: string,
    displayName: string,
    roomCode: string
  ): Promise<JoinRoomOutput>;
  leaveRoom(userId: string, roomId: string): Promise<{ left: boolean }>;
  addBotPlayer(params: {
    roomId: string;
    botName: string;
    difficulty: BotDifficulty;
  }): Promise<{ playerId: string }>;
  removeBotPlayer(roomId: string, botPlayerId: string): Promise<{ removed: boolean }>;
  setTemporaryBotTakeover(params: {
    roomId: string;
    playerId: string;
    active: boolean;
    difficulty?: BotDifficulty;
  }): Promise<void>;
  loadGameContext(roomId: string): Promise<LoadedGameContext | null>;
  selectSeatAtomic(params: {
    roomId: string;
    userId: string;
    seatIndex: number;
    expectedVersion: number;
    idempotencyKey: string;
  }): Promise<{ playerId: string; seatIndex: number; version: number }>;
  commitStateTransition(params: {
    context: LoadedGameContext;
    nextState: GameState;
    userId: string | null;
    actionType: string;
    expectedVersion: number;
    idempotencyKey: string;
    responsePayload: Record<string, unknown>;
  }): Promise<{ duplicate: boolean; version: number; payload: Record<string, unknown> }>;
  markPlayerConnected(roomId: string, userId: string): Promise<void>;
  recordHeartbeat(roomId: string, userId: string): Promise<void>;
  reconnectPlayerAtomic(params: {
    roomId: string;
    userId: string;
  }): Promise<{ playerId: string; version: number; wasTakeoverActive: boolean }>;
  listActiveGameRoomIds(): Promise<string[]>;
  getIdempotentResponse(
    idempotencyKey: string
  ): Promise<Record<string, unknown> | null>;
}

export class RepositoryError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: number = 400
  ) {
    super(message);
  }
}

function parseCardFromRow(row: {
  round_card_id: string;
  suit: string;
  rank: string;
  deck_number: number;
}): Card {
  return {
    id: row.round_card_id,
    suit: row.suit as Suit,
    rank: row.rank as Rank,
    deckNumber: row.deck_number,
  };
}

export class SupabaseGameRepository implements GameRepository {
  private readonly db = createServiceRoleClient();

  async ensureProfile(userId: string, displayName: string): Promise<void> {
    const cleanName = displayName.trim().slice(0, 50) || `Player-${userId.slice(0, 6)}`;
    const { error } = await this.db
      .from("profiles")
      .upsert({ id: userId, display_name: cleanName }, { onConflict: "id" });
    if (error) {
      throw new RepositoryError("PROFILE_ERROR", error.message, 500);
    }
  }

  async createRoom(input: CreateRoomInput): Promise<CreateRoomOutput> {
    if (input.teamCount < 2 || input.teamCount > 5) {
      throw new RepositoryError(
        "INVALID_TEAM_COUNT",
        "Team count must be between 2 and 5.",
        400
      );
    }

    await this.ensureProfile(input.hostUserId, input.displayName);

    let roomRow: { id: string; code: string } | null = null;
    for (let attempt = 0; attempt < 10; attempt++) {
      const code = generateRoomCode();
      const { data, error } = await this.db
        .from("rooms")
        .insert({
          code,
          host_user_id: input.hostUserId,
          status: "lobby",
        })
        .select("id, code")
        .single();

      if (!error && data) {
        roomRow = data;
        break;
      }
      if (error && !error.message.toLowerCase().includes("unique")) {
        throw new RepositoryError("ROOM_CREATE_FAILED", error.message, 500);
      }
    }

    if (!roomRow) {
      throw new RepositoryError(
        "ROOM_CODE_EXHAUSTED",
        "Could not generate a unique room code.",
        500
      );
    }

    const teamInserts = Array.from({ length: input.teamCount }, (_, idx) => ({
      room_id: roomRow!.id,
      name: `Team ${String.fromCharCode(65 + idx)}`,
      team_index: idx,
    }));

    const { error: teamsErr } = await this.db.from("teams").insert(teamInserts);
    if (teamsErr) {
      throw new RepositoryError("TEAMS_CREATE_FAILED", teamsErr.message, 500);
    }

    const { data: playerRow, error: playerErr } = await this.db
      .from("room_players")
      .insert({
        room_id: roomRow.id,
        user_id: input.hostUserId,
      })
      .select("id")
      .single();

    if (playerErr || !playerRow) {
      throw new RepositoryError(
        "PLAYER_JOIN_FAILED",
        playerErr?.message ?? "Failed to add host to room.",
        500
      );
    }

    const mergedConfig: EngineConfig = {
      ...DEFAULT_ENGINE_CONFIG,
      ...input.config,
    };

    const { data: gameRow, error: gameErr } = await this.db
      .from("games")
      .insert({
        room_id: roomRow.id,
        phase: "team_setup",
        config: mergedConfig,
      })
      .select("id")
      .single();

    if (gameErr || !gameRow) {
      throw new RepositoryError(
        "GAME_CREATE_FAILED",
        gameErr?.message ?? "Failed to initialize game.",
        500
      );
    }

    return {
      roomId: roomRow.id,
      roomCode: roomRow.code,
      gameId: gameRow.id,
      playerId: playerRow.id,
    };
  }

  async joinRoom(
    userId: string,
    displayName: string,
    roomCode: string
  ): Promise<JoinRoomOutput> {
    await this.ensureProfile(userId, displayName);
    const normalizedCode = roomCode.trim().toUpperCase();

    const { data: room, error: roomErr } = await this.db
      .from("rooms")
      .select("id, code, status")
      .eq("code", normalizedCode)
      .single();

    if (roomErr || !room) {
      throw new RepositoryError("ROOM_NOT_FOUND", "Room code not found.", 404);
    }

    const { data: game, error: gameErr } = await this.db
      .from("games")
      .select("id")
      .eq("room_id", room.id)
      .single();

    if (gameErr || !game) {
      throw new RepositoryError("GAME_NOT_FOUND", "Game record missing.", 404);
    }

    const { data: existingPlayer } = await this.db
      .from("room_players")
      .select("id")
      .eq("room_id", room.id)
      .eq("user_id", userId)
      .maybeSingle();

    if (existingPlayer) {
      await this.markPlayerConnected(room.id, userId);
      return {
        roomId: room.id,
        roomCode: room.code,
        gameId: game.id,
        playerId: existingPlayer.id,
        alreadyJoined: true,
      };
    }

    if (room.status !== "lobby") {
      throw new RepositoryError(
        "ROOM_ALREADY_STARTED",
        "Cannot join a game that has already started.",
        409
      );
    }

    const { data: inserted, error: insertErr } = await this.db
      .from("room_players")
      .insert({
        room_id: room.id,
        user_id: userId,
      })
      .select("id")
      .single();

    if (insertErr || !inserted) {
      throw new RepositoryError(
        "JOIN_FAILED",
        insertErr?.message ?? "Failed to join room.",
        500
      );
    }

    const { data: gRow } = await this.db
      .from("games")
      .select("id, version")
      .eq("room_id", room.id)
      .single();
    if (gRow) {
      await this.db
        .from("games")
        .update({ version: Number(gRow.version) + 1, updated_at: new Date().toISOString() })
        .eq("id", gRow.id);
    }

    return {
      roomId: room.id,
      roomCode: room.code,
      gameId: game.id,
      playerId: inserted.id,
      alreadyJoined: false,
    };
  }

  async leaveRoom(userId: string, roomId: string): Promise<{ left: boolean }> {
    const { data: room } = await this.db
      .from("rooms")
      .select("id, status, host_user_id")
      .eq("id", roomId)
      .single();

    if (!room) {
      throw new RepositoryError("ROOM_NOT_FOUND", "Room not found.", 404);
    }

    if (room.status !== "lobby") {
      throw new RepositoryError(
        "GAME_IN_PROGRESS",
        "Cannot leave lobby after the game has started. Disconnects preserve your seat.",
        409
      );
    }

    const { error } = await this.db
      .from("room_players")
      .delete()
      .eq("room_id", roomId)
      .eq("user_id", userId);

    if (error) {
      throw new RepositoryError("LEAVE_FAILED", error.message, 500);
    }

    const { data: gRow } = await this.db
      .from("games")
      .select("id, version")
      .eq("room_id", roomId)
      .single();
    if (gRow) {
      await this.db
        .from("games")
        .update({ version: Number(gRow.version) + 1, updated_at: new Date().toISOString() })
        .eq("id", gRow.id);
    }

    return { left: true };
  }

  async markPlayerConnected(roomId: string, userId: string): Promise<void> {
    await this.db
      .from("room_players")
      .update({
        is_connected: true,
        bot_takeover_active: false,
        last_seen_at: new Date().toISOString(),
      })
      .eq("room_id", roomId)
      .eq("user_id", userId);
  }

  async recordHeartbeat(roomId: string, userId: string): Promise<void> {
    await this.db
      .from("room_players")
      .update({
        is_connected: true,
        last_seen_at: new Date().toISOString(),
      })
      .eq("room_id", roomId)
      .eq("user_id", userId);
  }

  async reconnectPlayerAtomic(params: {
    roomId: string;
    userId: string;
  }): Promise<{ playerId: string; version: number; wasTakeoverActive: boolean }> {
    const { data: player, error: pErr } = await this.db
      .from("room_players")
      .select("id, bot_takeover_active")
      .eq("room_id", params.roomId)
      .eq("user_id", params.userId)
      .maybeSingle();

    if (pErr || !player) {
      throw new RepositoryError(
        "FORBIDDEN",
        "You are not a member of this room.",
        403
      );
    }

    const wasTakeoverActive = Boolean(player.bot_takeover_active);

    await this.db
      .from("room_players")
      .update({
        is_connected: true,
        bot_takeover_active: false,
        last_seen_at: new Date().toISOString(),
      })
      .eq("id", player.id);

    const { data: game } = await this.db
      .from("games")
      .select("id, version")
      .eq("room_id", params.roomId)
      .single();

    if (!game) {
      throw new RepositoryError("GAME_NOT_FOUND", "Game not found.", 404);
    }

    let nextVersion = Number(game.version);
    if (wasTakeoverActive) {
      nextVersion += 1;
      await this.db
        .from("games")
        .update({ version: nextVersion, updated_at: new Date().toISOString() })
        .eq("id", game.id);
    }

    return {
      playerId: player.id,
      version: nextVersion,
      wasTakeoverActive,
    };
  }

  async listActiveGameRoomIds(): Promise<string[]> {
    const { data } = await this.db
      .from("games")
      .select("room_id")
      .in("phase", ["leader_election", "bidding", "playing"]);
    return (data ?? []).map((r) => r.room_id as string);
  }

  async addBotPlayer(params: {
    roomId: string;
    botName: string;
    difficulty: BotDifficulty;
  }): Promise<{ playerId: string }> {
    const { data: room } = await this.db
      .from("rooms")
      .select("status")
      .eq("id", params.roomId)
      .single();

    if (!room) throw new RepositoryError("ROOM_NOT_FOUND", "Room not found.", 404);
    if (room.status !== "lobby") {
      throw new RepositoryError(
        "LOBBY_LOCKED",
        "Cannot add bots after the game has started.",
        409
      );
    }

    const { data, error } = await this.db
      .from("room_players")
      .insert({
        room_id: params.roomId,
        user_id: null,
        is_bot: true,
        bot_name: params.botName,
        bot_difficulty: params.difficulty,
        is_connected: true,
      })
      .select("id")
      .single();

    if (error || !data) {
      throw new RepositoryError(
        "BOT_ADD_FAILED",
        error?.message ?? "Failed to add AI bot.",
        500
      );
    }

    const { data: gRow } = await this.db
      .from("games")
      .select("id, version")
      .eq("room_id", params.roomId)
      .single();
    if (gRow) {
      await this.db
        .from("games")
        .update({ version: Number(gRow.version) + 1, updated_at: new Date().toISOString() })
        .eq("id", gRow.id);
    }

    return { playerId: data.id };
  }

  async removeBotPlayer(
    roomId: string,
    botPlayerId: string
  ): Promise<{ removed: boolean }> {
    const { data: room } = await this.db
      .from("rooms")
      .select("status")
      .eq("id", roomId)
      .single();

    if (!room) throw new RepositoryError("ROOM_NOT_FOUND", "Room not found.", 404);
    if (room.status !== "lobby") {
      throw new RepositoryError(
        "LOBBY_LOCKED",
        "Cannot remove bots after the game has started.",
        409
      );
    }

    const { error } = await this.db
      .from("room_players")
      .delete()
      .eq("id", botPlayerId)
      .eq("room_id", roomId)
      .eq("is_bot", true);

    if (error) {
      throw new RepositoryError("BOT_REMOVE_FAILED", error.message, 500);
    }

    const { data: gRow } = await this.db
      .from("games")
      .select("id, version")
      .eq("room_id", roomId)
      .single();
    if (gRow) {
      await this.db
        .from("games")
        .update({ version: Number(gRow.version) + 1, updated_at: new Date().toISOString() })
        .eq("id", gRow.id);
    }

    return { removed: true };
  }

  async setTemporaryBotTakeover(params: {
    roomId: string;
    playerId: string;
    active: boolean;
    difficulty?: BotDifficulty;
  }): Promise<void> {
    await this.db
      .from("room_players")
      .update({
        bot_takeover_active: params.active,
        is_connected: !params.active,
        ...(params.difficulty ? { bot_difficulty: params.difficulty } : {}),
      })
      .eq("id", params.playerId)
      .eq("room_id", params.roomId)
      .eq("is_bot", false);
  }

  async getIdempotentResponse(
    idempotencyKey: string
  ): Promise<Record<string, unknown> | null> {
    const { data } = await this.db
      .from("action_idempotency")
      .select("response_payload")
      .eq("idempotency_key", idempotencyKey)
      .maybeSingle();
    return (data?.response_payload as Record<string, unknown> | null) ?? null;
  }

  async selectSeatAtomic(params: {
    roomId: string;
    userId: string;
    seatIndex: number;
    expectedVersion: number;
    idempotencyKey: string;
  }): Promise<{ playerId: string; seatIndex: number; version: number }> {
    const { data, error } = await this.db.rpc("rpc_select_seat", {
      p_room_id: params.roomId,
      p_user_id: params.userId,
      p_seat_index: params.seatIndex,
      p_expected_version: params.expectedVersion,
      p_idempotency_key: params.idempotencyKey,
    });

    if (error) {
      const msg = error.message;
      if (msg.includes("SEAT_OCCUPIED")) {
        throw new RepositoryError("SEAT_OCCUPIED", "Seat is already occupied.", 409);
      }
      if (msg.includes("VERSION_CONFLICT")) {
        throw new RepositoryError("VERSION_CONFLICT", "Game state changed; please retry.", 409);
      }
      if (msg.includes("SEATING_LOCKED")) {
        throw new RepositoryError("SEATING_LOCKED", "Seating is locked.", 409);
      }
      if (msg.includes("NOT_IN_ROOM")) {
        throw new RepositoryError("FORBIDDEN", "You are not a member of this room.", 403);
      }
      throw new RepositoryError("SEAT_SELECT_FAILED", msg, 400);
    }

    return data as { playerId: string; seatIndex: number; version: number };
  }

  async loadGameContext(roomId: string): Promise<LoadedGameContext | null> {
    const { data: roomWithGames } = await this.db
      .from("rooms")
      .select("id, code, host_user_id, status, games(*)")
      .eq("id", roomId)
      .maybeSingle();

    if (!roomWithGames) return null;

    const gamesField = roomWithGames.games as unknown;
    const game = Array.isArray(gamesField)
      ? (gamesField[0] as Record<string, unknown> | undefined)
      : (gamesField as Record<string, unknown> | null);

    if (!game) return null;

    const room = {
      id: roomWithGames.id as string,
      code: roomWithGames.code as string,
      host_user_id: roomWithGames.host_user_id as string,
      status: roomWithGames.status as string,
    };
    const gameId = game.id as string;
    const gamePhase = game.phase as GamePhase;
    const currentRoundNum = Number(game.current_round ?? 0);

    const [
      { data: playerRows },
      { data: teamRows },
      voteRes,
      drawRes,
      { data: roundRows },
    ] = await Promise.all([
      this.db
        .from("room_players")
        .select(
          "id, user_id, team_id, seat_index, is_bot, bot_name, bot_difficulty, bot_takeover_active, is_connected, last_seen_at, profiles(display_name)"
        )
        .eq("room_id", roomId)
        .order("created_at", { ascending: true }),
      this.db
        .from("teams")
        .select("*")
        .eq("room_id", roomId)
        .order("team_index", { ascending: true }),
      gamePhase === "leader_election"
        ? this.db.from("leader_votes").select("*").eq("room_id", roomId)
        : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
      gamePhase === "dealer_selection" || currentRoundNum === 1
        ? this.db
            .from("dealer_draws")
            .select("*")
            .eq("game_id", gameId)
            .order("draw_iteration", { ascending: true })
        : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
      currentRoundNum > 0
        ? this.db
            .from("rounds")
            .select("*")
            .eq("game_id", gameId)
            .order("round_number", { ascending: true })
        : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
    ]);

    const voteRows = voteRes.data ?? [];
    const drawRows = drawRes.data ?? [];

    const userIdByPlayerId = new Map<string, string>();
    const playerIdByUserId = new Map<string, string>();

    const players: Player[] = (playerRows ?? []).map((row) => {
      if (row.user_id) {
        userIdByPlayerId.set(row.id, row.user_id);
        playerIdByUserId.set(row.user_id, row.id);
      }
      const profile = row.profiles as unknown as { display_name: string } | null;
      return {
        id: row.id,
        name: row.is_bot
          ? (row.bot_name ?? "AI Bot")
          : (profile?.display_name ?? "Player"),
        teamId: row.team_id,
        seatIndex: row.seat_index,
        isBot: Boolean(row.is_bot),
        botDifficulty: (row.bot_difficulty as BotDifficulty | null) ?? null,
        botTakeoverActive: Boolean(row.bot_takeover_active),
        isConnected: row.is_connected ?? true,
        lastSeenAt: row.last_seen_at ?? undefined,
      };
    });

    const teams: Team[] = (teamRows ?? []).map((t) => ({
      id: t.id,
      name: t.name,
      teamIndex: t.team_index,
      leaderPlayerId: t.leader_player_id,
      cumulativeScore: t.cumulative_score,
    }));

    const seats: (string | null)[] = Array.from({ length: players.length }, () => null);
    for (const p of players) {
      if (p.seatIndex !== null && p.seatIndex >= 0 && p.seatIndex < seats.length) {
        seats[p.seatIndex] = p.id;
      }
    }

    const leaderVotes: LeaderVote[] = voteRows.map((v) => ({
      teamId: v.team_id as string,
      voterPlayerId: v.voter_player_id as string,
      candidatePlayerId: v.candidate_player_id as string,
    }));

    const drawsByIter = new Map<number, DealerDrawEntry[]>();
    for (const d of drawRows) {
      const iter = Number(d.draw_iteration);
      const list = drawsByIter.get(iter) ?? [];
      list.push({
        playerId: d.player_id as string,
        card: {
          id: `draw-${iter}-${d.suit}-${d.rank}`,
          suit: d.suit as Suit,
          rank: d.rank as Rank,
          deckNumber: 1,
        },
        isValid: Boolean(d.is_valid),
        rankValue: Number(d.rank_value),
      });
      drawsByIter.set(iter, list);
    }

    const hydratedRounds: RoundState[] = [];
    for (const r of roundRows ?? []) {
      const roundNum = Number(r.round_number);
      const isActiveRound = roundNum === currentRoundNum;

      if (!isActiveRound) {
        // Historical completed round: metadata only (avoids N+1 queries on past tricks/hands)
        hydratedRounds.push({
          roundNumber: roundNum,
          deckCount: Number(r.deck_count),
          dealerSeatIndex: Number(r.dealer_seat_index),
          startingSeatIndex: Number(r.starting_seat_index),
          status: r.status as "bidding" | "playing" | "completed",
          biddingTeamOrder: r.bidding_team_order as string[],
          currentBiddingTeamIndex: Number(r.current_bidding_team_index),
          bids: {},
          hands: {},
          tricks: [],
          currentTrickIndex: 0,
          teamTricksWon: {},
          scores: [],
        });
        continue;
      }

      const [
        { data: handRows },
        { data: bidRows },
        { data: trickRows },
        scoreRes,
      ] = await Promise.all([
        this.db
          .from("player_hands")
          .select("player_id, round_card_id, suit, rank, deck_number")
          .eq("round_id", r.id)
          .eq("is_played", false),
        this.db.from("team_bids").select("*").eq("round_id", r.id),
        this.db
          .from("tricks")
          .select("*")
          .eq("round_id", r.id)
          .order("trick_number", { ascending: true }),
        r.status === "completed"
          ? this.db.from("round_team_scores").select("*").eq("round_id", r.id)
          : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
      ]);
      const scoreRows = scoreRes.data ?? [];

      const hands: Record<string, Card[]> = {};
      for (const p of players) hands[p.id] = [];
      for (const h of handRows ?? []) {
        hands[h.player_id] ??= [];
        hands[h.player_id]!.push(parseCardFromRow(h));
      }

      const bids: Record<string, TeamBid> = {};
      for (const b of bidRows ?? []) {
        bids[b.team_id] = {
          teamId: b.team_id,
          bidOrderIndex: b.bid_order_index,
          bidAmount: b.bid_amount,
          submittedByPlayerId: b.submitted_by_player_id,
        };
      }

      const trickIds = (trickRows ?? []).map((t) => t.id);
      const { data: playRows } =
        trickIds.length > 0
          ? await this.db
              .from("trick_plays")
              .select("*")
              .in("trick_id", trickIds)
              .order("play_order", { ascending: true })
          : { data: [] };

      const playsByTrick = new Map<string, TrickPlay[]>();
      for (const pl of playRows ?? []) {
        const list = playsByTrick.get(pl.trick_id) ?? [];
        list.push({
          playOrder: pl.play_order,
          playerId: pl.player_id,
          teamId: pl.team_id,
          seatIndex: pl.seat_index,
          card: parseCardFromRow(pl),
        });
        playsByTrick.set(pl.trick_id, list);
      }

      const teamTricksWon: Record<string, number> = {};
      for (const t of teams) teamTricksWon[t.id] = 0;

      const tricks: TrickState[] = (trickRows ?? []).map((t) => {
        if (t.winner_team_id) {
          teamTricksWon[t.winner_team_id] =
            (teamTricksWon[t.winner_team_id] ?? 0) + 1;
        }
        return {
          trickNumber: t.trick_number,
          startingSeatIndex: t.starting_seat_index,
          currentTurnSeatIndex: t.current_turn_seat_index,
          leadingSuit: t.leading_suit as Suit | null,
          plays: playsByTrick.get(t.id) ?? [],
          winnerPlayerId: t.winner_player_id,
          winnerTeamId: t.winner_team_id,
          status: t.status as "in_progress" | "completed",
        };
      });

      const scores: RoundTeamScore[] = scoreRows.map((s) => ({
        teamId: s.team_id as string,
        bid: Number(s.bid_amount),
        tricksWon: Number(s.tricks_won),
        roundScore: Number(s.round_score),
        cumulativeScoreAfter: Number(s.cumulative_score_after),
      }));

      hydratedRounds.push({
        roundNumber: roundNum,
        deckCount: Number(r.deck_count),
        dealerSeatIndex: Number(r.dealer_seat_index),
        startingSeatIndex: Number(r.starting_seat_index),
        status: r.status as "bidding" | "playing" | "completed",
        biddingTeamOrder: r.bidding_team_order as string[],
        currentBiddingTeamIndex: Number(r.current_bidding_team_index),
        bids,
        hands,
        tricks,
        currentTrickIndex: Math.max(0, tricks.length - 1),
        teamTricksWon,
        scores,
      });
    }

    const currentRound =
      hydratedRounds.find((r) => r.roundNumber === currentRoundNum) ?? null;
    const completedRounds = hydratedRounds.filter((r) => r.status === "completed");

    const state: GameState = {
      config: {
        ...DEFAULT_ENGINE_CONFIG,
        ...((game.config as Partial<EngineConfig>) ?? {}),
      },
      phase: gamePhase,
      players,
      teams,
      seats,
      seatingLocked: Boolean(game.seating_locked),
      leaderVotes,
      dealerSelectionHistory: Array.from(drawsByIter.values()),
      currentRoundNumber: currentRoundNum,
      currentRound,
      completedRounds,
      winnerTeamIds: (game.winner_team_ids as string[]) ?? [],
    };

    return {
      roomId: room.id,
      roomCode: room.code,
      hostUserId: room.host_user_id,
      roomStatus: room.status as "lobby" | "in_progress" | "completed",
      gameId,
      version: Number(game.version),
      state,
      userIdByPlayerId,
      playerIdByUserId,
    };
  }

  async commitStateTransition(params: {
    context: LoadedGameContext;
    nextState: GameState;
    userId: string | null;
    actionType: string;
    expectedVersion: number;
    idempotencyKey: string;
    responsePayload: Record<string, unknown>;
  }): Promise<{ duplicate: boolean; version: number; payload: Record<string, unknown> }> {
    const {
      context,
      nextState,
      userId,
      actionType,
      expectedVersion,
      idempotencyKey,
      responsePayload,
    } = params;

    const { data: lockRes, error: lockErr } = await this.db.rpc(
      "rpc_claim_action_lock",
      {
        p_game_id: context.gameId,
        p_user_id: userId,
        p_action_type: actionType,
        p_expected_version: expectedVersion,
        p_idempotency_key: idempotencyKey,
      }
    );

    if (lockErr) {
      if (lockErr.message.includes("VERSION_CONFLICT")) {
        throw new RepositoryError(
          "VERSION_CONFLICT",
          "Game state has changed since your last view.",
          409
        );
      }
      throw new RepositoryError("LOCK_FAILED", lockErr.message, 409);
    }

    const lock = lockRes as { duplicate: boolean; cached?: Record<string, unknown>; version?: number };
    if (lock.duplicate && lock.cached) {
      return {
        duplicate: true,
        version: Number(lock.cached["version"] ?? context.version),
        payload: lock.cached,
      };
    }

    // Diff players & teams: only persist rows that actually changed
    const prevPlayersById = new Map(context.state.players.map((p) => [p.id, p]));
    const prevTeamsById = new Map(context.state.teams.map((t) => [t.id, t]));

    const sideUpdates: PromiseLike<unknown>[] = [];

    for (const p of nextState.players) {
      const prev = prevPlayersById.get(p.id);
      if (!prev || prev.teamId !== p.teamId || prev.seatIndex !== p.seatIndex) {
        sideUpdates.push(
          this.db
            .from("room_players")
            .update({ team_id: p.teamId, seat_index: p.seatIndex })
            .eq("id", p.id)
        );
      }
    }

    for (const t of nextState.teams) {
      const prev = prevTeamsById.get(t.id);
      if (
        !prev ||
        prev.leaderPlayerId !== t.leaderPlayerId ||
        prev.cumulativeScore !== t.cumulativeScore
      ) {
        sideUpdates.push(
          this.db
            .from("teams")
            .update({
              leader_player_id: t.leaderPlayerId,
              cumulative_score: t.cumulativeScore,
            })
            .eq("id", t.id)
        );
      }
    }

    if (nextState.leaderVotes.length > context.state.leaderVotes.length) {
      const newVotes = nextState.leaderVotes.slice(context.state.leaderVotes.length);
      sideUpdates.push(
        this.db.from("leader_votes").insert(
          newVotes.map((v) => ({
            room_id: context.roomId,
            team_id: v.teamId,
            voter_player_id: v.voterPlayerId,
            candidate_player_id: v.candidatePlayerId,
          }))
        )
      );
    }

    if (
      nextState.dealerSelectionHistory.length >
      context.state.dealerSelectionHistory.length
    ) {
      const rows = nextState.dealerSelectionHistory.flatMap((iterDraws, idx) =>
        iterDraws.map((d) => ({
          game_id: context.gameId,
          draw_iteration: idx + 1,
          player_id: d.playerId,
          suit: d.card.suit,
          rank: d.card.rank,
          is_valid: d.isValid,
          rank_value: d.rankValue,
        }))
      );
      if (rows.length > 0) {
        sideUpdates.push(this.db.from("dealer_draws").insert(rows));
      }
    }

    if (sideUpdates.length > 0) {
      await Promise.all(sideUpdates);
    }

    // Persist only newly completed round and/or current round
    const roundsToSync: RoundState[] = [];
    for (const cr of nextState.completedRounds) {
      if (!context.state.completedRounds.some((old) => old.roundNumber === cr.roundNumber)) {
        roundsToSync.push(cr);
      }
    }
    if (
      nextState.currentRound &&
      !roundsToSync.some((r) => r.roundNumber === nextState.currentRound!.roundNumber)
    ) {
      roundsToSync.push(nextState.currentRound);
    }

    for (const round of roundsToSync) {
      const prevRound =
        context.state.currentRound?.roundNumber === round.roundNumber
          ? context.state.currentRound
          : null;
      const isNewRound = prevRound === null;

      let roundRowId: string | null = null;
      if (
        isNewRound ||
        prevRound.status !== round.status ||
        prevRound.currentBiddingTeamIndex !== round.currentBiddingTeamIndex
      ) {
        const { data: roundRow } = await this.db
          .from("rounds")
          .upsert(
            {
              game_id: context.gameId,
              round_number: round.roundNumber,
              deck_count: round.deckCount,
              dealer_seat_index: round.dealerSeatIndex,
              starting_seat_index: round.startingSeatIndex,
              bidding_team_order: round.biddingTeamOrder,
              current_bidding_team_index: round.currentBiddingTeamIndex,
              status: round.status,
            },
            { onConflict: "game_id,round_number" }
          )
          .select("id")
          .single();
        roundRowId = roundRow?.id ?? null;
      } else {
        const { data: roundRow } = await this.db
          .from("rounds")
          .select("id")
          .eq("game_id", context.gameId)
          .eq("round_number", round.roundNumber)
          .single();
        roundRowId = roundRow?.id ?? null;
      }

      if (!roundRowId) continue;

      const roundOps: PromiseLike<unknown>[] = [];

      if (isNewRound) {
        const handInserts = Object.entries(round.hands).flatMap(([playerId, cards]) => {
          const ownerUserId = context.userIdByPlayerId.get(playerId) ?? null;
          return cards.map((card) => ({
            round_id: roundRowId!,
            player_id: playerId,
            user_id: ownerUserId,
            round_card_id: card.id,
            deck_number: card.deckNumber,
            suit: card.suit,
            rank: card.rank,
            is_played: false,
          }));
        });
        if (handInserts.length > 0) {
          roundOps.push(this.db.from("player_hands").insert(handInserts));
        }

        const bidInserts = Object.values(round.bids).map((b) => ({
          round_id: roundRowId!,
          team_id: b.teamId,
          bid_order_index: b.bidOrderIndex,
          bid_amount: b.bidAmount,
          submitted_by_player_id: b.submittedByPlayerId,
          submitted_at: b.bidAmount !== null ? new Date().toISOString() : null,
        }));
        if (bidInserts.length > 0) {
          roundOps.push(
            this.db.from("team_bids").upsert(bidInserts, { onConflict: "round_id,team_id" })
          );
        }
      } else {
        // Diff hands in memory to mark only newly played card(s)
        const nextCardIds = new Set(
          Object.values(round.hands).flatMap((cards) => cards.map((c) => c.id))
        );
        const newlyPlayedCardIds = Object.values(prevRound.hands)
          .flatMap((cards) => cards.map((c) => c.id))
          .filter((id) => !nextCardIds.has(id));

        if (newlyPlayedCardIds.length > 0) {
          roundOps.push(
            this.db
              .from("player_hands")
              .update({ is_played: true })
              .eq("round_id", roundRowId)
              .in("round_card_id", newlyPlayedCardIds)
          );
        }

        // Sync bids only if any bid changed
        const changedBids = Object.values(round.bids).filter((b) => {
          const prevB = prevRound.bids[b.teamId];
          return !prevB || prevB.bidAmount !== b.bidAmount;
        });
        if (changedBids.length > 0) {
          roundOps.push(
            this.db.from("team_bids").upsert(
              changedBids.map((b) => ({
                round_id: roundRowId!,
                team_id: b.teamId,
                bid_order_index: b.bidOrderIndex,
                bid_amount: b.bidAmount,
                submitted_by_player_id: b.submittedByPlayerId,
                submitted_at: b.bidAmount !== null ? new Date().toISOString() : null,
              })),
              { onConflict: "round_id,team_id" }
            )
          );
        }
      }

      // Sync ONLY new or changed tricks (and only new trick_plays)
      const tricksToSync = round.tricks.filter((trick, idx) => {
        const prevTrick = prevRound?.tricks[idx];
        if (!prevTrick) return true;
        return (
          prevTrick.status !== trick.status ||
          prevTrick.currentTurnSeatIndex !== trick.currentTurnSeatIndex ||
          prevTrick.leadingSuit !== trick.leadingSuit ||
          prevTrick.winnerPlayerId !== trick.winnerPlayerId ||
          prevTrick.plays.length !== trick.plays.length
        );
      });

      if (tricksToSync.length > 0) {
        const trickUpserts = tricksToSync.map(async (trick) => {
          const { data: trickRow } = await this.db
            .from("tricks")
            .upsert(
              {
                round_id: roundRowId!,
                trick_number: trick.trickNumber,
                starting_seat_index: trick.startingSeatIndex,
                current_turn_seat_index: trick.currentTurnSeatIndex,
                leading_suit: trick.leadingSuit,
                winner_player_id: trick.winnerPlayerId,
                winner_team_id: trick.winnerTeamId,
                status: trick.status,
              },
              { onConflict: "round_id,trick_number" }
            )
            .select("id")
            .single();

          if (trickRow && trick.plays.length > 0) {
            const prevTrick = prevRound?.tricks.find(
              (pt) => pt.trickNumber === trick.trickNumber
            );
            const newPlays = prevTrick
              ? trick.plays.slice(prevTrick.plays.length)
              : trick.plays;

            if (newPlays.length > 0) {
              await this.db.from("trick_plays").upsert(
                newPlays.map((p) => ({
                  trick_id: trickRow.id,
                  play_order: p.playOrder,
                  player_id: p.playerId,
                  team_id: p.teamId,
                  seat_index: p.seatIndex,
                  round_card_id: p.card.id,
                  deck_number: p.card.deckNumber,
                  suit: p.card.suit,
                  rank: p.card.rank,
                })),
                { onConflict: "trick_id,play_order" }
              );
            }
          }
        });
        roundOps.push(...trickUpserts);
      }

      if (round.scores.length > 0 && (!prevRound || prevRound.scores.length === 0)) {
        roundOps.push(
          this.db.from("round_team_scores").upsert(
            round.scores.map((s) => ({
              round_id: roundRowId,
              team_id: s.teamId,
              bid_amount: s.bid,
              tricks_won: s.tricksWon,
              round_score: s.roundScore,
              cumulative_score_after: s.cumulativeScoreAfter,
            })),
            { onConflict: "round_id,team_id" }
          )
        );
      }

      if (roundOps.length > 0) {
        await Promise.all(roundOps);
      }
    }

    const nextVersion = expectedVersion + 1;
    const activeTrick =
      nextState.currentRound?.tricks[nextState.currentRound.currentTrickIndex] ??
      null;

    const nextRoomStatus =
      nextState.phase === "completed"
        ? "completed"
        : nextState.phase === "team_setup"
          ? "lobby"
          : "in_progress";

    const finalPayload = { ...responsePayload, version: nextVersion };

    const finalWrites: PromiseLike<unknown>[] = [
      this.db
        .from("games")
        .update({
          phase: nextState.phase,
          seating_locked: nextState.seatingLocked,
          current_round: nextState.currentRoundNumber,
          dealer_seat_index: nextState.currentRound?.dealerSeatIndex ?? null,
          starting_seat_index: nextState.currentRound?.startingSeatIndex ?? null,
          current_turn_seat_index: activeTrick?.currentTurnSeatIndex ?? null,
          winner_team_ids: nextState.winnerTeamIds,
          version: nextVersion,
          updated_at: new Date().toISOString(),
        })
        .eq("id", context.gameId),
      this.db.from("action_idempotency").insert({
        idempotency_key: idempotencyKey,
        game_id: context.gameId,
        user_id: userId,
        action_type: actionType,
        response_payload: finalPayload,
      }),
    ];

    if (nextRoomStatus !== context.roomStatus) {
      finalWrites.push(
        this.db
          .from("rooms")
          .update({ status: nextRoomStatus, updated_at: new Date().toISOString() })
          .eq("id", context.roomId)
      );
    }

    await Promise.all(finalWrites);

    return {
      duplicate: false,
      version: nextVersion,
      payload: finalPayload,
    };
  }
}
