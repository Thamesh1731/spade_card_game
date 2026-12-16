import { createStandardDeck } from "./deck";
import { shuffleCards } from "./shuffle";
import {
  err,
  ok,
  type Card,
  type DealerDrawEntry,
  type EngineConfig,
  type EngineResult,
  type Rank,
  type RngFn,
} from "./types";

/**
 * Valid dealer-selection ranks: A > 10 > 9 > 8 > 7 > 6 > 5 > 4 > 3 > 2.
 * J, Q, and K are invalid for initial dealer selection.
 */
export const DEALER_DRAW_RANK_VALUES: Readonly<Partial<Record<Rank, number>>> = {
  "2": 2,
  "3": 3,
  "4": 4,
  "5": 5,
  "6": 6,
  "7": 7,
  "8": 8,
  "9": 9,
  "10": 10,
  A: 14,
};

export function isValidDealerDrawCard(card: Card): boolean {
  return DEALER_DRAW_RANK_VALUES[card.rank] !== undefined;
}

export function getDealerDrawRankValue(card: Card): number {
  return DEALER_DRAW_RANK_VALUES[card.rank] ?? 0;
}

export interface DealerDrawRoundResult {
  readonly draws: readonly DealerDrawEntry[];
  readonly winnerPlayerId: string | null;
  readonly tiedPlayerIds: readonly string[];
  readonly allInvalid: boolean;
}

/**
 * Executes a single dealer-selection draw among `eligiblePlayerIds` from a shuffled 52-card deck.
 */
export function runDealerDrawRound(
  eligiblePlayerIds: readonly string[],
  shuffledDeck: readonly Card[]
): EngineResult<DealerDrawRoundResult> {
  if (eligiblePlayerIds.length === 0) {
    return err("NO_PLAYERS", "Cannot run dealer selection with zero players.");
  }
  if (shuffledDeck.length < eligiblePlayerIds.length) {
    return err(
      "INSUFFICIENT_CARDS",
      "Deck does not have enough cards for all eligible players."
    );
  }

  const draws: DealerDrawEntry[] = eligiblePlayerIds.map((playerId, idx) => {
    const card = shuffledDeck[idx]!;
    const isValid = isValidDealerDrawCard(card);
    return {
      playerId,
      card,
      isValid,
      rankValue: isValid ? getDealerDrawRankValue(card) : 0,
    };
  });

  const validDraws = draws.filter((d) => d.isValid);
  if (validDraws.length === 0) {
    return ok({
      draws,
      winnerPlayerId: null,
      tiedPlayerIds: [...eligiblePlayerIds],
      allInvalid: true,
    });
  }

  let highestValue = -1;
  let tiedPlayerIds: string[] = [];
  for (const draw of validDraws) {
    if (draw.rankValue > highestValue) {
      highestValue = draw.rankValue;
      tiedPlayerIds = [draw.playerId];
    } else if (draw.rankValue === highestValue) {
      tiedPlayerIds.push(draw.playerId);
    }
  }

  return ok({
    draws,
    winnerPlayerId: tiedPlayerIds.length === 1 ? tiedPlayerIds[0]! : null,
    tiedPlayerIds,
    allInvalid: false,
  });
}

export interface InitialDealerSelectionResult {
  readonly dealerPlayerId: string;
  readonly dealerSeatIndex: number;
  readonly startingSeatIndex: number;
  readonly history: readonly (readonly DealerDrawEntry[])[];
}

/**
 * Runs the complete initial dealer selection process, redrawing only tied players
 * (or all players if all drew J/Q/K per config §25.2) until a single dealer is selected.
 */
export function selectInitialDealer(
  seatedPlayerIds: readonly string[],
  rng: RngFn,
  config: EngineConfig
): EngineResult<InitialDealerSelectionResult> {
  if (seatedPlayerIds.length < 2) {
    return err("NOT_ENOUGH_PLAYERS", "At least 2 seated players are required.");
  }

  let eligible = [...seatedPlayerIds];
  const history: DealerDrawEntry[][] = [];
  const maxIterations = 100;

  for (let iter = 0; iter < maxIterations; iter++) {
    const deck = shuffleCards(createStandardDeck(1), rng);
    const roundRes = runDealerDrawRound(eligible, deck);
    if (!roundRes.ok) return roundRes;

    const { draws, winnerPlayerId, tiedPlayerIds, allInvalid } = roundRes.value;
    history.push([...draws]);

    if (winnerPlayerId !== null) {
      const dealerSeatIndex = seatedPlayerIds.indexOf(winnerPlayerId);
      const startingSeatIndex = (dealerSeatIndex + 1) % seatedPlayerIds.length;
      return ok({
        dealerPlayerId: winnerPlayerId,
        dealerSeatIndex,
        startingSeatIndex,
        history,
      });
    }

    if (allInvalid) {
      // §25.2 configurable policy
      if (config.allInvalidDealerDrawPolicy === "redraw_all") {
        eligible = [...eligible];
      }
    } else {
      // Only tied highest-valid-card players draw again
      eligible = [...tiedPlayerIds];
    }
  }

  return err(
    "DEALER_SELECTION_EXCEEDED_LIMIT",
    "Dealer selection did not converge within safety limit."
  );
}
