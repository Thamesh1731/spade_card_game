import { err, ok, type Card, type EngineConfig, type EngineResult } from "./types";

export interface DealResult {
  readonly hands: Readonly<Record<string, readonly Card[]>>;
  readonly remainingDeck: readonly Card[];
}

/**
 * Deals `cardsPerPlayer` cards one at a time in clockwise seating order.
 * Supports configurable first recipient (§25.4).
 */
export function dealRoundCards(
  shuffledDeck: readonly Card[],
  seatedPlayerIds: readonly string[],
  dealerSeatIndex: number,
  cardsPerPlayer: number,
  firstRecipient: EngineConfig["firstDealtCardRecipient"] = "clockwise_of_dealer"
): EngineResult<DealResult> {
  const playerCount = seatedPlayerIds.length;
  if (playerCount === 0) {
    return err("NO_PLAYERS", "Cannot deal cards with zero players.");
  }
  if (dealerSeatIndex < 0 || dealerSeatIndex >= playerCount) {
    return err("INVALID_DEALER_SEAT", "Dealer seat index is out of bounds.");
  }
  if (!Number.isInteger(cardsPerPlayer) || cardsPerPlayer <= 0) {
    return err("INVALID_CARD_COUNT", "cardsPerPlayer must be a positive integer.");
  }

  const totalNeeded = playerCount * cardsPerPlayer;
  if (shuffledDeck.length < totalNeeded) {
    return err(
      "INSUFFICIENT_CARDS",
      `Deck has ${shuffledDeck.length} cards but ${totalNeeded} are required.`
    );
  }

  const handsMap: Record<string, Card[]> = {};
  for (const playerId of seatedPlayerIds) {
    handsMap[playerId] = [];
  }

  const startOffset =
    firstRecipient === "clockwise_of_dealer"
      ? (dealerSeatIndex + 1) % playerCount
      : dealerSeatIndex;

  let deckCursor = 0;
  for (let roundIdx = 0; roundIdx < cardsPerPlayer; roundIdx++) {
    for (let step = 0; step < playerCount; step++) {
      const seatIdx = (startOffset + step) % playerCount;
      const playerId = seatedPlayerIds[seatIdx]!;
      const card = shuffledDeck[deckCursor++]!;
      handsMap[playerId]!.push(card);
    }
  }

  return ok({
    hands: handsMap,
    remainingDeck: shuffledDeck.slice(deckCursor),
  });
}
