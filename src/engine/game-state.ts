import { validateBid } from "./bidding";
import { validateCardPlay } from "./card-validation";
import { selectInitialDealer } from "./dealer-selection";
import { samePhysicalCard } from "./deck";
import { castLeaderVote, resolveTeamLeader } from "./leader-election";
import {
  getNextRoundDealerAndStarter,
  initializeRound,
  scoreCompletedRound,
  TOTAL_ROUNDS,
} from "./round-management";
import { determineFinalWinners } from "./scoring";
import {
  createEmptySeats,
  selectSeat,
  validateCircularSeating,
} from "./seating";
import { assignPlayerToTeam, validateTeams } from "./teams";
import {
  getNextTrickStartingSeatIndex,
  resolveTrickWinner,
} from "./trick-resolution";
import {
  DEFAULT_ENGINE_CONFIG,
  err,
  ok,
  type Card,
  type EngineConfig,
  type EngineResult,
  type GameState,
  type Player,
  type RngFn,
  type Team,
  type TrickPlay,
  type TrickState,
} from "./types";

/** Creates a fresh GameState in the `team_setup` lobby phase. */
export function createGameState(params: {
  players: readonly { id: string; name: string }[];
  teams: readonly { id: string; name: string }[];
  config?: Partial<EngineConfig>;
}): GameState {
  const config: EngineConfig = { ...DEFAULT_ENGINE_CONFIG, ...params.config };
  const players: Player[] = params.players.map((p) => ({
    id: p.id,
    name: p.name,
    teamId: null,
    seatIndex: null,
  }));
  const teams: Team[] = params.teams.map((t, idx) => ({
    id: t.id,
    name: t.name,
    teamIndex: idx,
    leaderPlayerId: null,
    cumulativeScore: 0,
  }));

  return {
    config,
    phase: "team_setup",
    players,
    teams,
    seats: createEmptySeats(players.length),
    seatingLocked: false,
    leaderVotes: [],
    dealerSelectionHistory: [],
    currentRoundNumber: 0,
    currentRound: null,
    completedRounds: [],
    winnerTeamIds: [],
  };
}

export function setPlayerTeam(
  state: GameState,
  playerId: string,
  teamId: string
): EngineResult<GameState> {
  if (state.phase !== "team_setup" || state.seatingLocked) {
    return err("LOBBY_LOCKED", "Teams cannot be changed after the game starts.");
  }
  const res = assignPlayerToTeam(state.players, state.teams, playerId, teamId);
  if (!res.ok) return res;
  return ok({ ...state, players: res.value });
}

export function setPlayerSeat(
  state: GameState,
  playerId: string,
  targetSeatIndex: number
): EngineResult<GameState> {
  if (state.phase !== "team_setup" || state.seatingLocked) {
    return err("SEATING_LOCKED", "Seats cannot be changed after the game starts.");
  }
  const res = selectSeat(state.seats, state.players, playerId, targetSeatIndex);
  if (!res.ok) return res;
  return ok({ ...state, seats: res.value.seats, players: res.value.players });
}

/**
 * Validates teams (2–5 equal size) and circular opponent-neighbour seating,
 * locks seating, and advances to `leader_election`.
 */
export function lockSeatingAndStartGame(state: GameState): EngineResult<GameState> {
  if (state.phase !== "team_setup") {
    return err("INVALID_PHASE", "Game has already started.");
  }
  const teamValidation = validateTeams(state.teams, state.players);
  if (!teamValidation.ok) return teamValidation;

  const seatValidation = validateCircularSeating(
    state.seats,
    state.players,
    state.teams
  );
  if (!seatValidation.ok) return seatValidation;

  return ok({
    ...state,
    seatingLocked: true,
    phase: "leader_election",
  });
}

function getSeatedPlayers(state: GameState): Player[] {
  const playerMap = new Map(state.players.map((p) => [p.id, p]));
  return state.seats.map((pid) => playerMap.get(pid!)!);
}

/**
 * Records a leader election vote; once all players have voted, resolves all team leaders
 * using `rng` and advances to `dealer_selection`.
 */
export function submitLeaderVote(
  state: GameState,
  voterPlayerId: string,
  candidatePlayerId: string,
  rng: RngFn
): EngineResult<GameState> {
  if (state.phase !== "leader_election") {
    return err("INVALID_PHASE", "Not currently in leader election phase.");
  }

  const voter = state.players.find((p) => p.id === voterPlayerId);
  const candidate = state.players.find((p) => p.id === candidatePlayerId);
  if (!voter || !candidate) {
    return err("UNKNOWN_PLAYER", "Voter or candidate player not found.");
  }

  const voteRes = castLeaderVote(
    state.leaderVotes,
    voter,
    candidate,
    state.config
  );
  if (!voteRes.ok) return voteRes;

  const nextVotes = voteRes.value;
  if (nextVotes.length < state.players.length) {
    return ok({ ...state, leaderVotes: nextVotes });
  }

  // All players have voted — resolve every team's leader
  const updatedTeams: Team[] = [];
  for (const team of state.teams) {
    const memberIds = state.players
      .filter((p) => p.teamId === team.id)
      .map((p) => p.id);
    const res = resolveTeamLeader(team.id, memberIds, nextVotes, rng);
    if (!res.ok) return res;
    updatedTeams.push({ ...team, leaderPlayerId: res.value.leaderPlayerId });
  }

  return ok({
    ...state,
    leaderVotes: nextVotes,
    teams: updatedTeams,
    phase: "dealer_selection",
  });
}

/**
 * Conducts initial dealer selection and immediately initializes Round 1 (`bidding` phase).
 */
export function runInitialDealerSelectionAndStartRound1(
  state: GameState,
  rng: RngFn
): EngineResult<GameState> {
  if (state.phase !== "dealer_selection") {
    return err("INVALID_PHASE", "Not currently in dealer selection phase.");
  }

  const seatedPlayers = getSeatedPlayers(state);
  const seatedIds = seatedPlayers.map((p) => p.id);

  const dealerRes = selectInitialDealer(seatedIds, rng, state.config);
  if (!dealerRes.ok) return dealerRes;

  const round1Res = initializeRound({
    roundNumber: 1,
    seatedPlayers,
    teams: state.teams,
    dealerSeatIndex: dealerRes.value.dealerSeatIndex,
    startingSeatIndex: dealerRes.value.startingSeatIndex,
    rng,
    config: state.config,
  });
  if (!round1Res.ok) return round1Res;

  return ok({
    ...state,
    phase: "bidding",
    dealerSelectionHistory: dealerRes.value.history,
    currentRoundNumber: 1,
    currentRound: round1Res.value,
  });
}

/**
 * Submits a team's collective bid for the current round.
 * Transitions to `playing` once all teams have submitted their bids.
 */
export function submitTeamBid(
  state: GameState,
  teamId: string,
  playerId: string,
  bidAmount: number
): EngineResult<GameState> {
  if (state.phase !== "bidding" || !state.currentRound) {
    return err("INVALID_PHASE", "Not currently in bidding phase.");
  }

  const round = state.currentRound;
  const team = state.teams.find((t) => t.id === teamId);
  if (!team) {
    return err("UNKNOWN_TEAM", `Team "${teamId}" does not exist.`);
  }

  const expectedTeamId =
    round.biddingTeamOrder[round.currentBiddingTeamIndex] ?? "";
  const existingBid = round.bids[teamId];

  const validRes = validateBid({
    team,
    playerId,
    bidAmount,
    roundNumber: round.roundNumber,
    expectedTeamId,
    existingBid,
    config: state.config,
  });
  if (!validRes.ok) return validRes;

  const isModification =
    existingBid !== undefined && existingBid.bidAmount !== null;
  const nextBids = {
    ...round.bids,
    [teamId]: {
      ...existingBid!,
      bidAmount: validRes.value,
      submittedByPlayerId: playerId,
    },
  };

  const nextBiddingIdx = isModification
    ? round.currentBiddingTeamIndex
    : round.currentBiddingTeamIndex + 1;

  const allTeamsBid = nextBiddingIdx >= round.biddingTeamOrder.length;

  return ok({
    ...state,
    phase: allTeamsBid ? "playing" : "bidding",
    currentRound: {
      ...round,
      status: allTeamsBid ? "playing" : "bidding",
      currentBiddingTeamIndex: nextBiddingIdx,
      bids: nextBids,
    },
  });
}

/**
 * Plays a card in the current trick, resolves completed tricks, scores completed rounds,
 * and advances through Round 13 to `completed`.
 */
export function playTrickCard(
  state: GameState,
  playerId: string,
  card: Card,
  rng: RngFn
): EngineResult<GameState> {
  if (state.phase !== "playing" || !state.currentRound) {
    return err("INVALID_PHASE", "Not currently in playing phase.");
  }

  const round = state.currentRound;
  const trick = round.tricks[round.currentTrickIndex];
  if (!trick || trick.status !== "in_progress") {
    return err("NO_ACTIVE_TRICK", "No active trick in progress.");
  }

  const seatedPlayers = getSeatedPlayers(state);
  const totalPlayers = seatedPlayers.length;
  const expectedPlayer = seatedPlayers[trick.currentTurnSeatIndex];
  if (!expectedPlayer || expectedPlayer.id !== playerId) {
    return err("OUT_OF_TURN", "It is not this player's turn to play.");
  }

  const playerHand = round.hands[playerId] ?? [];
  const cardRes = validateCardPlay(playerHand, card, trick.leadingSuit);
  if (!cardRes.ok) return cardRes;

  const playedCard = cardRes.value;
  const nextHand = playerHand.filter((c) => !samePhysicalCard(c, playedCard));
  const nextHands = { ...round.hands, [playerId]: nextHand };

  const playOrder = trick.plays.length;
  const nextPlay: TrickPlay = {
    playOrder,
    playerId,
    teamId: expectedPlayer.teamId!,
    seatIndex: trick.currentTurnSeatIndex,
    card: playedCard,
  };

  const nextPlays = [...trick.plays, nextPlay];
  const nextLeadingSuit = trick.leadingSuit ?? playedCard.suit;
  const trickComplete = nextPlays.length === totalPlayers;

  if (!trickComplete) {
    const nextTurnSeat = (trick.currentTurnSeatIndex + 1) % totalPlayers;
    const updatedTrick: TrickState = {
      ...trick,
      leadingSuit: nextLeadingSuit,
      plays: nextPlays,
      currentTurnSeatIndex: nextTurnSeat,
    };
    const nextTricks = round.tricks.map((t, idx) =>
      idx === round.currentTrickIndex ? updatedTrick : t
    );

    return ok({
      ...state,
      currentRound: {
        ...round,
        hands: nextHands,
        tricks: nextTricks,
      },
    });
  }

  // Trick complete — resolve winner
  const resolution = resolveTrickWinner(nextPlays, nextLeadingSuit);
  if (!resolution.ok) return resolution;

  const completedTrick: TrickState = {
    ...trick,
    leadingSuit: nextLeadingSuit,
    plays: nextPlays,
    winnerPlayerId: resolution.value.winnerPlayerId,
    winnerTeamId: resolution.value.winnerTeamId,
    status: "completed",
  };

  const nextTeamTricksWon = {
    ...round.teamTricksWon,
    [resolution.value.winnerTeamId]:
      (round.teamTricksWon[resolution.value.winnerTeamId] ?? 0) + 1,
  };

  const nextTricks = round.tricks.map((t, idx) =>
    idx === round.currentTrickIndex ? completedTrick : t
  );

  const isRoundComplete = round.tricks.length === round.roundNumber;

  if (!isRoundComplete) {
    const nextTrickStarter = getNextTrickStartingSeatIndex(
      trick.startingSeatIndex,
      totalPlayers
    );
    const newTrick: TrickState = {
      trickNumber: round.tricks.length + 1,
      startingSeatIndex: nextTrickStarter,
      currentTurnSeatIndex: nextTrickStarter,
      leadingSuit: null,
      plays: [],
      winnerPlayerId: null,
      winnerTeamId: null,
      status: "in_progress",
    };

    return ok({
      ...state,
      currentRound: {
        ...round,
        hands: nextHands,
        tricks: [...nextTricks, newTrick],
        currentTrickIndex: round.currentTrickIndex + 1,
        teamTricksWon: nextTeamTricksWon,
      },
    });
  }

  // Round complete — score round and advance or finish game
  const roundAfterPlay = {
    ...round,
    status: "completed" as const,
    hands: nextHands,
    tricks: nextTricks,
    teamTricksWon: nextTeamTricksWon,
  };

  const scoreRes = scoreCompletedRound(roundAfterPlay, state.teams);
  if (!scoreRes.ok) return scoreRes;

  const finalizedRound = {
    ...roundAfterPlay,
    scores: scoreRes.value.scores,
  };
  const updatedTeams = scoreRes.value.updatedTeams;
  const completedRounds = [...state.completedRounds, finalizedRound];

  if (round.roundNumber === TOTAL_ROUNDS) {
    const finalResult = determineFinalWinners(updatedTeams, state.config);
    return ok({
      ...state,
      phase: "completed",
      teams: updatedTeams,
      currentRound: finalizedRound,
      completedRounds,
      winnerTeamIds: finalResult.winners.map((w) => w.id),
    });
  }

  const { dealerSeatIndex, startingSeatIndex } = getNextRoundDealerAndStarter(
    round.startingSeatIndex,
    totalPlayers
  );

  const nextRoundRes = initializeRound({
    roundNumber: round.roundNumber + 1,
    seatedPlayers,
    teams: updatedTeams,
    dealerSeatIndex,
    startingSeatIndex,
    rng,
    config: state.config,
  });
  if (!nextRoundRes.ok) return nextRoundRes;

  return ok({
    ...state,
    phase: "bidding",
    teams: updatedTeams,
    currentRoundNumber: round.roundNumber + 1,
    currentRound: nextRoundRes.value,
    completedRounds,
  });
}

/**
 * Returns only the public game view (strips all private player hands).
 */
export function getPublicGameView(state: GameState) {
  return {
    phase: state.phase,
    players: state.players,
    teams: state.teams,
    seats: state.seats,
    seatingLocked: state.seatingLocked,
    currentRoundNumber: state.currentRoundNumber,
    winnerTeamIds: state.winnerTeamIds,
    currentRound: state.currentRound
      ? {
          roundNumber: state.currentRound.roundNumber,
          deckCount: state.currentRound.deckCount,
          dealerSeatIndex: state.currentRound.dealerSeatIndex,
          startingSeatIndex: state.currentRound.startingSeatIndex,
          status: state.currentRound.status,
          biddingTeamOrder: state.currentRound.biddingTeamOrder,
          currentBiddingTeamIndex: state.currentRound.currentBiddingTeamIndex,
          bids: state.currentRound.bids,
          tricks: state.currentRound.tricks,
          currentTrickIndex: state.currentRound.currentTrickIndex,
          teamTricksWon: state.currentRound.teamTricksWon,
          scores: state.currentRound.scores,
          handCounts: Object.fromEntries(
            Object.entries(state.currentRound.hands).map(([pid, hand]) => [
              pid,
              hand.length,
            ])
          ),
        }
      : null,
  };
}

/**
 * Returns ONLY the specified player's private hand for the current round.
 */
export function getPrivatePlayerHand(
  state: GameState,
  playerId: string
): readonly Card[] {
  return state.currentRound?.hands[playerId] ?? [];
}
