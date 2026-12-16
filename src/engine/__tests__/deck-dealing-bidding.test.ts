import { describe, expect, it } from "vitest";
import {
  DEFAULT_ENGINE_CONFIG,
  calculateRequiredDecks,
  createDecksForRound,
  createStandardDeck,
  dealRoundCards,
  getBiddingTeamOrder,
  shuffleCards,
  validateBid,
  type Player,
  type Team,
} from "../index";
import { createSeededRng } from "./test-helpers";

describe("Deck Management & Dealing (SKILL.md §7, §8)", () => {
  it("builds a 52-card standard deck with 13 cards per suit and no Jokers", () => {
    const deck = createStandardDeck(1);
    expect(deck).toHaveLength(52);
    const suits = ["spades", "hearts", "diamonds", "clubs"] as const;
    for (const suit of suits) {
      expect(deck.filter((c) => c.suit === suit)).toHaveLength(13);
    }
  });

  it("calculates required decks dynamically for 8 players across all 13 rounds", () => {
    // Matches SKILL.md §7 table: Rounds 1-6 -> 1 deck, Rounds 7-13 -> 2 decks
    for (let round = 1; round <= 6; round++) {
      expect(calculateRequiredDecks(8, round)).toBe(1);
    }
    for (let round = 7; round <= 13; round++) {
      expect(calculateRequiredDecks(8, round)).toBe(2);
    }
  });

  it("distinguishes duplicate cards across multiple decks with unique physical IDs", () => {
    const { deckCount, cards } = createDecksForRound(8, 13);
    expect(deckCount).toBe(2);
    expect(cards).toHaveLength(104);
    const aceOfSpadesCopies = cards.filter(
      (c) => c.suit === "spades" && c.rank === "A"
    );
    expect(aceOfSpadesCopies).toHaveLength(2);
    expect(aceOfSpadesCopies[0]!.deckNumber).toBe(1);
    expect(aceOfSpadesCopies[1]!.deckNumber).toBe(2);
    expect(aceOfSpadesCopies[0]!.id).not.toBe(aceOfSpadesCopies[1]!.id);
  });

  it("deals N cards per player one at a time in clockwise order", () => {
    const deck = shuffleCards(createStandardDeck(1), createSeededRng(99));
    const seated = ["p1", "p2", "p3", "p4"];
    // Dealer is seat 1 (p2), so first card goes to seat 2 (p3)
    const res = dealRoundCards(deck, seated, 1, 3, "clockwise_of_dealer");
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.value.hands["p3"]![0]!.id).toBe(deck[0]!.id);
    expect(res.value.hands["p4"]![0]!.id).toBe(deck[1]!.id);
    expect(res.value.hands["p1"]![0]!.id).toBe(deck[2]!.id);
    expect(res.value.hands["p2"]![0]!.id).toBe(deck[3]!.id);
    expect(res.value.hands["p3"]).toHaveLength(3);
    expect(res.value.remainingDeck).toHaveLength(52 - 12);
  });
});

describe("Bidding System (SKILL.md §10)", () => {
  const players: Player[] = [
    { id: "p1", name: "P1", teamId: "t1", seatIndex: 0 },
    { id: "p2", name: "P2", teamId: "t2", seatIndex: 1 },
    { id: "p3", name: "P3", teamId: "t3", seatIndex: 2 },
    { id: "p4", name: "P4", teamId: "t1", seatIndex: 3 },
    { id: "p5", name: "P5", teamId: "t2", seatIndex: 4 },
    { id: "p6", name: "P6", teamId: "t3", seatIndex: 5 },
  ];

  const teams: Team[] = [
    { id: "t1", name: "Team A", teamIndex: 0, leaderPlayerId: "p1", cumulativeScore: 0 },
    { id: "t2", name: "Team B", teamIndex: 1, leaderPlayerId: "p2", cumulativeScore: 0 },
    { id: "t3", name: "Team C", teamIndex: 2, leaderPlayerId: "p3", cumulativeScore: 0 },
  ];

  it("orders team bidding clockwise starting with the starting player's team", () => {
    const order = getBiddingTeamOrder(players, 2); // seat 2 is p3 (t3)
    expect(order.ok).toBe(true);
    if (order.ok) {
      expect(order.value).toEqual(["t3", "t1", "t2"]);
    }
  });

  it("allows 0 to roundNumber bids, rejects negative/excess bids, and enforces leader-only", () => {
    expect(
      validateBid({
        team: teams[0]!,
        playerId: "p1",
        bidAmount: 0,
        roundNumber: 5,
        expectedTeamId: "t1",
        existingBid: undefined,
        config: DEFAULT_ENGINE_CONFIG,
      }).ok
    ).toBe(true);

    expect(
      validateBid({
        team: teams[0]!,
        playerId: "p1",
        bidAmount: 5,
        roundNumber: 5,
        expectedTeamId: "t1",
        existingBid: undefined,
        config: DEFAULT_ENGINE_CONFIG,
      }).ok
    ).toBe(true);

    // Non-leader rejected
    const nonLeader = validateBid({
      team: teams[0]!,
      playerId: "p4",
      bidAmount: 2,
      roundNumber: 5,
      expectedTeamId: "t1",
      existingBid: undefined,
      config: DEFAULT_ENGINE_CONFIG,
    });
    expect(nonLeader.ok).toBe(false);

    // Negative rejected
    expect(
      validateBid({
        team: teams[0]!,
        playerId: "p1",
        bidAmount: -1,
        roundNumber: 5,
        expectedTeamId: "t1",
        existingBid: undefined,
        config: DEFAULT_ENGINE_CONFIG,
      }).ok
    ).toBe(false);

    // Above round limit rejected
    expect(
      validateBid({
        team: teams[0]!,
        playerId: "p1",
        bidAmount: 6,
        roundNumber: 5,
        expectedTeamId: "t1",
        existingBid: undefined,
        config: DEFAULT_ENGINE_CONFIG,
      }).ok
    ).toBe(false);
  });
});
