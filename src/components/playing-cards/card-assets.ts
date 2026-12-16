import type { Card, Suit } from "@/engine";

export const CARD_ASPECT_RATIO = 254 / 354;

export function getCardImageSrc(card: Pick<Card, "rank" | "suit">): string {
  return `/assets/cards/${card.rank}_${card.suit}.png`;
}

export const CARD_BACK_IMAGE_SRC = "/assets/cards/back.png";

export const SUIT_SYMBOLS: Readonly<Record<Suit, string>> = {
  spades: "♠",
  hearts: "♥",
  diamonds: "♦",
  clubs: "♣",
};

export const SUIT_LABELS: Readonly<Record<Suit, string>> = {
  spades: "Spades (Trump)",
  hearts: "Hearts",
  diamonds: "Diamonds",
  clubs: "Clubs",
};
