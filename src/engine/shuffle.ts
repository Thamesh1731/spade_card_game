import type { Card, RngFn } from "./types";

/**
 * Picks a deterministic-when-injected integer index in [0, length - 1].
 */
export function pickRandomIndex(length: number, rng: RngFn): number {
  if (!Number.isInteger(length) || length <= 0) {
    throw new Error("length must be a positive integer");
  }
  const raw = rng();
  const clamped = Math.min(Math.max(raw, 0), 0.9999999999999999);
  return Math.floor(clamped * length);
}

/**
 * Fisher-Yates shuffle returning a new array without mutating the input.
 * Uses the injected RNG so shuffles are reproducible in tests.
 */
export function shuffleCards(cards: readonly Card[], rng: RngFn): Card[] {
  const copy = [...cards];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = pickRandomIndex(i + 1, rng);
    const tmp = copy[i]!;
    copy[i] = copy[j]!;
    copy[j] = tmp;
  }
  return copy;
}
