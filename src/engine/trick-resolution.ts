import { RANK_VALUES, TRUMP_SUIT } from "./deck";
import { err, ok, type EngineResult, type Suit, type TrickPlay } from "./types";

export interface TrickResolutionResult {
  readonly winnerPlay: TrickPlay;
  readonly winnerPlayerId: string;
  readonly winnerTeamId: string;
  readonly winningReason: "highest_spade" | "highest_leading_suit";
}

/**
 * Determines the winner of a completed trick according to SKILL.md §13:
 * 1. If one or more Spades are played, the highest-ranked Spade wins (Spades are always trump).
 * 2. Otherwise, the highest-ranked card of `leadingSuit` wins.
 * 3. Off-suit non-Spade cards can never win.
 * 4. Duplicate cards (same suit & rank from multiple decks): the identical card played LAST
 *    (highest `playOrder`) wins.
 */
export function resolveTrickWinner(
  plays: readonly TrickPlay[],
  leadingSuit: Suit
): EngineResult<TrickResolutionResult> {
  if (plays.length === 0) {
    return err("EMPTY_TRICK", "Cannot resolve a trick with no plays.");
  }

  const spades = plays.filter((p) => p.card.suit === TRUMP_SUIT);
  const candidates =
    spades.length > 0
      ? spades
      : plays.filter((p) => p.card.suit === leadingSuit);

  if (candidates.length === 0) {
    return err(
      "NO_ELIGIBLE_CARDS",
      "No plays matched Spades or the leading suit."
    );
  }

  let best = candidates[0]!;
  for (let i = 1; i < candidates.length; i++) {
    const candidate = candidates[i]!;
    const bestVal = RANK_VALUES[best.card.rank];
    const candVal = RANK_VALUES[candidate.card.rank];

    if (candVal > bestVal) {
      best = candidate;
    } else if (candVal === bestVal && candidate.playOrder > best.playOrder) {
      // Duplicate card rule: identical card played last takes precedence
      best = candidate;
    }
  }

  return ok({
    winnerPlay: best,
    winnerPlayerId: best.playerId,
    winnerTeamId: best.teamId,
    winningReason: spades.length > 0 ? "highest_spade" : "highest_leading_suit",
  });
}

/**
 * SKILL.md §14: The next trick's starting player rotates clockwise from the previous trick's
 * starting player, regardless of who won the previous trick.
 */
export function getNextTrickStartingSeatIndex(
  currentTrickStartingSeatIndex: number,
  totalPlayers: number
): number {
  if (!Number.isInteger(totalPlayers) || totalPlayers <= 0) {
    throw new Error("totalPlayers must be a positive integer");
  }
  return (currentTrickStartingSeatIndex + 1) % totalPlayers;
}
