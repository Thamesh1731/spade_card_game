import { samePhysicalCard } from "./deck";
import { err, ok, type Card, type EngineResult, type Suit } from "./types";

/**
 * Returns the subset of cards in `hand` that are legal to play given `leadingSuit`.
 * - If `leadingSuit` is null (player is leading the trick), any card in hand is legal.
 * - If player holds at least one card of `leadingSuit`, ONLY cards of `leadingSuit` are legal
 *   (even if the player also holds Spades).
 * - If player has no card of `leadingSuit`, any card in hand (including Spades) is legal.
 */
export function getLegalCards(
  hand: readonly Card[],
  leadingSuit: Suit | null
): Card[] {
  if (leadingSuit === null) {
    return [...hand];
  }
  const matchingSuit = hand.filter((c) => c.suit === leadingSuit);
  if (matchingSuit.length > 0) {
    return matchingSuit;
  }
  return [...hand];
}

/**
 * Validates that `cardToPlay` is in `hand` and obeys the follow-suit rule.
 */
export function validateCardPlay(
  hand: readonly Card[],
  cardToPlay: Card,
  leadingSuit: Suit | null
): EngineResult<Card> {
  const heldCard = hand.find((c) => samePhysicalCard(c, cardToPlay));
  if (!heldCard) {
    return err(
      "CARD_NOT_IN_HAND",
      `Player does not hold card ${cardToPlay.rank} of ${cardToPlay.suit} (deck ${cardToPlay.deckNumber}).`
    );
  }

  if (leadingSuit !== null) {
    const hasLeadingSuit = hand.some((c) => c.suit === leadingSuit);
    if (hasLeadingSuit && heldCard.suit !== leadingSuit) {
      return err(
        "MUST_FOLLOW_SUIT",
        `Player must follow the leading suit (${leadingSuit}) when holding a card of that suit.`
      );
    }
  }

  return ok(heldCard);
}
