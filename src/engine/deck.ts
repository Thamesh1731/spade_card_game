import type { Card, Rank, Suit } from "./types";

export const SUITS: readonly Suit[] = ["spades", "hearts", "diamonds", "clubs"];

export const RANKS: readonly Rank[] = [
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "10",
  "J",
  "Q",
  "K",
  "A",
];

export const TRUMP_SUIT: Suit = "spades";

export const CARDS_PER_DECK = 52;

/** Standard card ranking: A > K > Q > J > 10 > ... > 2. */
export const RANK_VALUES: Readonly<Record<Rank, number>> = {
  "2": 2,
  "3": 3,
  "4": 4,
  "5": 5,
  "6": 6,
  "7": 7,
  "8": 8,
  "9": 9,
  "10": 10,
  J: 11,
  Q: 12,
  K: 13,
  A: 14,
};

/**
 * Calculates the number of standard 52-card decks required for a round:
 * ceil((totalPlayers * cardsPerPlayer) / 52).
 */
export function calculateRequiredDecks(
  totalPlayers: number,
  cardsPerPlayer: number
): number {
  if (!Number.isInteger(totalPlayers) || totalPlayers <= 0) {
    throw new Error("totalPlayers must be a positive integer");
  }
  if (!Number.isInteger(cardsPerPlayer) || cardsPerPlayer <= 0) {
    throw new Error("cardsPerPlayer must be a positive integer");
  }
  return Math.ceil((totalPlayers * cardsPerPlayer) / CARDS_PER_DECK);
}

/** Creates a single standard 52-card deck (13 per suit, no Jokers). */
export function createStandardDeck(deckNumber = 1): Card[] {
  if (!Number.isInteger(deckNumber) || deckNumber < 1) {
    throw new Error("deckNumber must be a positive integer");
  }
  const deck: Card[] = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      deck.push({
        id: `d${deckNumber}-${suit}-${rank}`,
        suit,
        rank,
        deckNumber,
      });
    }
  }
  return deck;
}

/** Prepares the combined multi-deck pool required for a given round and player count. */
export function createDecksForRound(
  totalPlayers: number,
  roundNumber: number
): { deckCount: number; cards: Card[] } {
  const deckCount = calculateRequiredDecks(totalPlayers, roundNumber);
  const cards: Card[] = [];
  for (let d = 1; d <= deckCount; d++) {
    cards.push(...createStandardDeck(d));
  }
  return { deckCount, cards };
}

export function samePhysicalCard(a: Card, b: Card): boolean {
  return (
    a.suit === b.suit &&
    a.rank === b.rank &&
    a.deckNumber === b.deckNumber &&
    a.id === b.id
  );
}

export function sameSuitAndRank(a: Card, b: Card): boolean {
  return a.suit === b.suit && a.rank === b.rank;
}
