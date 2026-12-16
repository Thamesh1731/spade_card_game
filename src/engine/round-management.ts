import { getBiddingTeamOrder } from "./bidding";
import { dealRoundCards } from "./dealing";
import { createDecksForRound } from "./deck";
import { calculateTeamRoundScore } from "./scoring";
import { shuffleCards } from "./shuffle";
import {
  err,
  ok,
  type EngineConfig,
  type EngineResult,
  type Player,
  type RngFn,
  type RoundState,
  type RoundTeamScore,
  type Team,
  type TeamBid,
  type TrickState,
} from "./types";

export const TOTAL_ROUNDS = 13;

/**
 * SKILL.md §9:
 * - The player who started the previous round becomes the dealer for the next round.
 * - The player immediately clockwise of that dealer starts the next round.
 */
export function getNextRoundDealerAndStarter(
  previousRoundStartingSeatIndex: number,
  totalPlayers: number
): { dealerSeatIndex: number; startingSeatIndex: number } {
  if (!Number.isInteger(totalPlayers) || totalPlayers <= 0) {
    throw new Error("totalPlayers must be a positive integer");
  }
  const dealerSeatIndex = previousRoundStartingSeatIndex;
  const startingSeatIndex = (dealerSeatIndex + 1) % totalPlayers;
  return { dealerSeatIndex, startingSeatIndex };
}

/**
 * Prepares a fresh RoundState for `roundNumber` (1..13):
 * calculates decks, shuffles, deals `roundNumber` cards per player,
 * determines clockwise team bidding order, and initializes empty Trick 1.
 */
export function initializeRound(params: {
  roundNumber: number;
  seatedPlayers: readonly Player[];
  teams: readonly Team[];
  dealerSeatIndex: number;
  startingSeatIndex: number;
  rng: RngFn;
  config: EngineConfig;
}): EngineResult<RoundState> {
  const {
    roundNumber,
    seatedPlayers,
    teams,
    dealerSeatIndex,
    startingSeatIndex,
    rng,
    config,
  } = params;

  if (roundNumber < 1 || roundNumber > TOTAL_ROUNDS) {
    return err(
      "INVALID_ROUND_NUMBER",
      `Round number must be between 1 and ${TOTAL_ROUNDS}.`
    );
  }

  const { deckCount, cards } = createDecksForRound(
    seatedPlayers.length,
    roundNumber
  );
  const shuffled = shuffleCards(cards, rng);
  const seatedIds = seatedPlayers.map((p) => p.id);

  const dealRes = dealRoundCards(
    shuffled,
    seatedIds,
    dealerSeatIndex,
    roundNumber,
    config.firstDealtCardRecipient
  );
  if (!dealRes.ok) return dealRes;

  const bidOrderRes = getBiddingTeamOrder(seatedPlayers, startingSeatIndex);
  if (!bidOrderRes.ok) return bidOrderRes;

  const bids: Record<string, TeamBid> = {};
  bidOrderRes.value.forEach((teamId, idx) => {
    bids[teamId] = {
      teamId,
      bidOrderIndex: idx,
      bidAmount: null,
      submittedByPlayerId: null,
    };
  });

  const teamTricksWon: Record<string, number> = {};
  for (const team of teams) {
    teamTricksWon[team.id] = 0;
  }

  const firstTrick: TrickState = {
    trickNumber: 1,
    startingSeatIndex,
    currentTurnSeatIndex: startingSeatIndex,
    leadingSuit: null,
    plays: [],
    winnerPlayerId: null,
    winnerTeamId: null,
    status: "in_progress",
  };

  return ok({
    roundNumber,
    deckCount,
    dealerSeatIndex,
    startingSeatIndex,
    status: "bidding",
    biddingTeamOrder: bidOrderRes.value,
    currentBiddingTeamIndex: 0,
    bids,
    hands: dealRes.value.hands,
    tricks: [firstTrick],
    currentTrickIndex: 0,
    teamTricksWon,
    scores: [],
  });
}

/**
 * Computes round and cumulative scores for every team at the end of a round.
 */
export function scoreCompletedRound(
  round: RoundState,
  teams: readonly Team[]
): EngineResult<{ scores: RoundTeamScore[]; updatedTeams: Team[] }> {
  const scores: RoundTeamScore[] = [];
  const updatedTeams: Team[] = [];

  for (const team of teams) {
    const teamBid = round.bids[team.id];
    if (!teamBid || teamBid.bidAmount === null) {
      return err(
        "MISSING_TEAM_BID",
        `Cannot score round: team "${team.name}" has no recorded bid.`
      );
    }
    const tricksWon = round.teamTricksWon[team.id] ?? 0;
    const roundScore = calculateTeamRoundScore(teamBid.bidAmount, tricksWon);
    const cumulativeScoreAfter = team.cumulativeScore + roundScore;

    scores.push({
      teamId: team.id,
      bid: teamBid.bidAmount,
      tricksWon,
      roundScore,
      cumulativeScoreAfter,
    });

    updatedTeams.push({
      ...team,
      cumulativeScore: cumulativeScoreAfter,
    });
  }

  return ok({ scores, updatedTeams });
}
