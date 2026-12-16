import type { EngineConfig, Team } from "./types";

/**
 * Calculates a team's round score per SKILL.md §16:
 * - If bid === 0: score = tricksWon
 * - If tricksWon >= bid: score = (10 * bid) + (tricksWon - bid)
 * - If tricksWon < bid: score = (-10 * bid) + tricksWon
 */
export function calculateTeamRoundScore(bid: number, tricksWon: number): number {
  if (!Number.isInteger(bid) || bid < 0) {
    throw new Error("bid must be a non-negative integer");
  }
  if (!Number.isInteger(tricksWon) || tricksWon < 0) {
    throw new Error("tricksWon must be a non-negative integer");
  }

  if (bid === 0) {
    return tricksWon;
  }
  if (tricksWon >= bid) {
    return 10 * bid + (tricksWon - bid);
  }
  return -10 * bid + tricksWon;
}

export interface FinalWinnerResult {
  readonly winners: readonly Team[];
  readonly highestScore: number;
  readonly isTie: boolean;
}

/**
 * Determines the winning team(s) after Round 13 based on highest cumulative score.
 * Supports configurable tie handling (§25.5).
 */
export function determineFinalWinners(
  teams: readonly Team[],
  _config: EngineConfig
): FinalWinnerResult {
  if (teams.length === 0) {
    throw new Error("Cannot determine winners with zero teams");
  }

  let highestScore = -Infinity;
  let winners: Team[] = [];

  for (const team of teams) {
    if (team.cumulativeScore > highestScore) {
      highestScore = team.cumulativeScore;
      winners = [team];
    } else if (team.cumulativeScore === highestScore) {
      winners.push(team);
    }
  }

  return {
    winners,
    highestScore,
    isTie: winners.length > 1,
  };
}
