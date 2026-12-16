import { describe, expect, it } from "vitest";
import {
  TOTAL_ROUNDS,
  buildAlternatingSeating,
  calculateTeamRoundScore,
  createGameState,
  getLegalCards,
  getNextRoundDealerAndStarter,
  getNextTrickStartingSeatIndex,
  getPrivatePlayerHand,
  getPublicGameView,
  lockSeatingAndStartGame,
  playTrickCard,
  resolveTrickWinner,
  runInitialDealerSelectionAndStartRound1,
  setPlayerSeat,
  setPlayerTeam,
  submitLeaderVote,
  submitTeamBid,
  validateCardPlay,
  type Card,
  type GameState,
  type TrickPlay,
} from "../index";
import { createSeededRng } from "./test-helpers";

const c = (
  rank: Card["rank"],
  suit: Card["suit"],
  deckNumber = 1
): Card => ({
  id: `d${deckNumber}-${suit}-${rank}`,
  suit,
  rank,
  deckNumber,
});

describe("Card Play Validation & Trick Resolution (SKILL.md §12, §13, §14)", () => {
  it("enforces follow-suit even when holding Spades, and allows Spades when void", () => {
    const hand = [c("A", "hearts"), c("2", "spades"), c("K", "clubs")];

    // Leading suit is hearts -> must play hearts, cannot trump with 2 of Spades
    const illegalTrump = validateCardPlay(hand, c("2", "spades"), "hearts");
    expect(illegalTrump.ok).toBe(false);
    if (!illegalTrump.ok) {
      expect(illegalTrump.code).toBe("MUST_FOLLOW_SUIT");
    }

    const legalFollow = validateCardPlay(hand, c("A", "hearts"), "hearts");
    expect(legalFollow.ok).toBe(true);

    // Leading suit is diamonds (void) -> any card including 2 of Spades is legal
    expect(getLegalCards(hand, "diamonds")).toHaveLength(3);
    expect(validateCardPlay(hand, c("2", "spades"), "diamonds").ok).toBe(true);
  });

  it("resolves tricks: 2 of Spades beats Ace of Hearts; highest Spade wins; last-played duplicate wins", () => {
    const plays1: TrickPlay[] = [
      { playOrder: 0, playerId: "p1", teamId: "t1", seatIndex: 0, card: c("A", "hearts") },
      { playOrder: 1, playerId: "p2", teamId: "t2", seatIndex: 1, card: c("2", "spades") },
      { playOrder: 2, playerId: "p3", teamId: "t1", seatIndex: 2, card: c("K", "hearts") },
      { playOrder: 3, playerId: "p4", teamId: "t2", seatIndex: 3, card: c("10", "clubs") },
    ];
    const r1 = resolveTrickWinner(plays1, "hearts");
    expect(r1.ok).toBe(true);
    if (r1.ok) {
      expect(r1.value.winnerPlayerId).toBe("p2");
      expect(r1.value.winningReason).toBe("highest_spade");
    }

    // Duplicate Ace of Spades: last-played (p3, playOrder 2) wins
    const playsDup: TrickPlay[] = [
      { playOrder: 0, playerId: "p1", teamId: "t1", seatIndex: 0, card: c("10", "spades", 1) },
      { playOrder: 1, playerId: "p2", teamId: "t2", seatIndex: 1, card: c("A", "spades", 1) },
      { playOrder: 2, playerId: "p3", teamId: "t1", seatIndex: 2, card: c("A", "spades", 2) },
      { playOrder: 3, playerId: "p4", teamId: "t2", seatIndex: 3, card: c("7", "hearts", 1) },
    ];
    const rDup = resolveTrickWinner(playsDup, "spades");
    expect(rDup.ok).toBe(true);
    if (rDup.ok) {
      expect(rDup.value.winnerPlayerId).toBe("p3");
    }

    // No Spades: highest of leading suit wins, off-suit Ace loses
    const playsNoSpade: TrickPlay[] = [
      { playOrder: 0, playerId: "p1", teamId: "t1", seatIndex: 0, card: c("10", "diamonds") },
      { playOrder: 1, playerId: "p2", teamId: "t2", seatIndex: 1, card: c("A", "clubs") },
      { playOrder: 2, playerId: "p3", teamId: "t1", seatIndex: 2, card: c("K", "diamonds") },
      { playOrder: 3, playerId: "p4", teamId: "t2", seatIndex: 3, card: c("2", "hearts") },
    ];
    const rNoSpade = resolveTrickWinner(playsNoSpade, "diamonds");
    expect(rNoSpade.ok).toBe(true);
    if (rNoSpade.ok) {
      expect(rNoSpade.value.winnerPlayerId).toBe("p3");
      expect(rNoSpade.value.winningReason).toBe("highest_leading_suit");
    }
  });

  it("rotates trick starter and round dealer strictly clockwise", () => {
    expect(getNextTrickStartingSeatIndex(0, 5)).toBe(1);
    expect(getNextTrickStartingSeatIndex(4, 5)).toBe(0);

    // Round 1: dealer 0, starter 1 -> Round 2: dealer 1, starter 2
    expect(getNextRoundDealerAndStarter(1, 4)).toEqual({
      dealerSeatIndex: 1,
      startingSeatIndex: 2,
    });
  });
});

describe("Scoring System (SKILL.md §16)", () => {
  it("matches all scoring examples from SKILL.md", () => {
    expect(calculateTeamRoundScore(4, 4)).toBe(40);
    expect(calculateTeamRoundScore(4, 5)).toBe(41);
    expect(calculateTeamRoundScore(2, 4)).toBe(22);

    expect(calculateTeamRoundScore(4, 3)).toBe(-37);
    expect(calculateTeamRoundScore(4, 2)).toBe(-38);
    expect(calculateTeamRoundScore(4, 0)).toBe(-40);

    expect(calculateTeamRoundScore(0, 0)).toBe(0);
    expect(calculateTeamRoundScore(0, 2)).toBe(2);
    expect(calculateTeamRoundScore(0, 4)).toBe(4);
  });
});

describe("Full 13-Round Automated Game Simulations", () => {
  function simulateFullGame(teamCount: number, playersPerTeam: number, seed: number) {
    const rng = createSeededRng(seed);
    const totalPlayers = teamCount * playersPerTeam;
    const teams = Array.from({ length: teamCount }, (_, i) => ({
      id: `t${i + 1}`,
      name: `Team ${i + 1}`,
    }));
    const players = Array.from({ length: totalPlayers }, (_, i) => ({
      id: `p${i + 1}`,
      name: `Player ${i + 1}`,
    }));

    let state = createGameState({ players, teams });

    // Assign teams & alternating valid seats
    for (let i = 0; i < players.length; i++) {
      const tId = teams[i % teamCount]!.id;
      state = (setPlayerTeam(state, players[i]!.id, tId) as { ok: true; value: GameState }).value;
    }
    const alt = buildAlternatingSeating(state.players, state.teams);
    expect(alt.ok).toBe(true);
    if (!alt.ok) throw new Error(alt.message);

    for (let seatIdx = 0; seatIdx < alt.value.seats.length; seatIdx++) {
      state = (
        setPlayerSeat(state, alt.value.seats[seatIdx]!, seatIdx) as {
          ok: true;
          value: GameState;
        }
      ).value;
    }

    state = (lockSeatingAndStartGame(state) as { ok: true; value: GameState }).value;
    expect(state.phase).toBe("leader_election");

    // Leader election: every player votes for first member of their team
    for (const p of state.players) {
      const teamCandidate = state.players.find((c) => c.teamId === p.teamId)!;
      state = (
        submitLeaderVote(state, p.id, teamCandidate.id, rng) as {
          ok: true;
          value: GameState;
        }
      ).value;
    }
    expect(state.phase).toBe("dealer_selection");

    state = (
      runInitialDealerSelectionAndStartRound1(state, rng) as {
        ok: true;
        value: GameState;
      }
    ).value;
    expect(state.phase).toBe("bidding");

    // Play all 13 rounds
    while (state.phase !== "completed") {
      const round = state.currentRound!;
      expect(state.phase).toBe("bidding");

      // Public view must never expose hands
      const publicView = getPublicGameView(state);
      expect((publicView.currentRound as Record<string, unknown>)["hands"]).toBeUndefined();

      // Each team leader bids
      for (const teamId of round.biddingTeamOrder) {
        const team = state.teams.find((t) => t.id === teamId)!;
        const bidAmount = Math.min(round.roundNumber, Math.floor(rng() * (round.roundNumber + 1)));
        state = (
          submitTeamBid(state, teamId, team.leaderPlayerId!, bidAmount) as {
            ok: true;
            value: GameState;
          }
        ).value;
      }
      expect(state.phase).toBe("playing");

      // Play all N tricks
      for (let t = 0; t < round.roundNumber; t++) {
        for (let p = 0; p < totalPlayers; p++) {
          const activeRound = state.currentRound!;
          const trick = activeRound.tricks[activeRound.currentTrickIndex]!;
          const playerId = state.seats[trick.currentTurnSeatIndex]!;
          const hand = getPrivatePlayerHand(state, playerId);
          const legal = getLegalCards(hand, trick.leadingSuit);
          const chosen = legal[Math.floor(rng() * legal.length)]!;

          state = (
            playTrickCard(state, playerId, chosen, rng) as {
              ok: true;
              value: GameState;
            }
          ).value;
        }
      }
    }

    expect(state.phase).toBe("completed");
    expect(state.completedRounds).toHaveLength(TOTAL_ROUNDS);
    expect(state.winnerTeamIds.length).toBeGreaterThanOrEqual(1);

    // Verify trick totals and hand exhaustion for every completed round
    for (const r of state.completedRounds) {
      const totalTricks = Object.values(r.teamTricksWon).reduce((a, b) => a + b, 0);
      expect(totalTricks).toBe(r.roundNumber);
      for (const hand of Object.values(r.hands)) {
        expect(hand).toHaveLength(0);
      }
    }

    return state;
  }

  it("completes a full 13-round game with 2 teams (4 players)", () => {
    const finalState = simulateFullGame(2, 2, 101);
    expect(finalState.currentRoundNumber).toBe(13);
  });

  it("completes a full 13-round game with 3 teams (6 players)", () => {
    const finalState = simulateFullGame(3, 2, 202);
    expect(finalState.currentRoundNumber).toBe(13);
  });

  it("completes a full 13-round game with 4 teams (8 players, multi-deck rounds 7-13)", () => {
    const finalState = simulateFullGame(4, 2, 303);
    expect(finalState.completedRounds[5]!.deckCount).toBe(1);
    expect(finalState.completedRounds[6]!.deckCount).toBe(2);
    expect(finalState.completedRounds[12]!.deckCount).toBe(2);
  });
});
