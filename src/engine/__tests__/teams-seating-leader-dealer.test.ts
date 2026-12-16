import { describe, expect, it } from "vitest";
import {
  DEFAULT_ENGINE_CONFIG,
  assignTeamsBalanced,
  buildAlternatingSeating,
  castLeaderVote,
  createEmptySeats,
  createGameState,
  lockSeatingAndStartGame,
  resolveTeamLeader,
  runDealerDrawRound,
  selectInitialDealer,
  selectSeat,
  setPlayerSeat,
  setPlayerTeam,
  validateCircularSeating,
  validateTeams,
  type Card,
  type Player,
  type Team,
} from "../index";
import { createSeededRng } from "./test-helpers";

function makeTeams(count: number): Team[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `t${i + 1}`,
    name: `Team ${String.fromCharCode(65 + i)}`,
    teamIndex: i,
    leaderPlayerId: null,
    cumulativeScore: 0,
  }));
}

function makePlayers(count: number): Player[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `p${i + 1}`,
    name: `Player ${i + 1}`,
    teamId: null,
    seatIndex: null,
  }));
}

describe("Teams & Player-Selected Seating (SKILL.md §3, §4, §27)", () => {
  it("validates 2 to 5 teams with equal sizes and rejects invalid counts/sizes", () => {
    const oneTeam = makeTeams(1);
    const sixTeams = makeTeams(6);
    expect(validateTeams(oneTeam, makePlayers(2)).ok).toBe(false);
    expect(validateTeams(sixTeams, makePlayers(6)).ok).toBe(false);

    const twoTeams = makeTeams(2);
    const threePlayers = makePlayers(3).map((p, idx) => ({
      ...p,
      teamId: idx < 2 ? "t1" : "t2",
    }));
    const unequalRes = validateTeams(twoTeams, threePlayers);
    expect(unequalRes.ok).toBe(false);
    if (!unequalRes.ok) {
      expect(unequalRes.code).toBe("UNEQUAL_TEAM_SIZES");
    }
  });

  it("supports player-selected seating, moving seats, and rejects occupied seats", () => {
    const players = makePlayers(4);
    let seats = createEmptySeats(4);

    const r1 = selectSeat(seats, players, "p1", 0);
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;
    seats = r1.value.seats;

    // p2 cannot take occupied seat 0
    const rConflict = selectSeat(seats, r1.value.players, "p2", 0);
    expect(rConflict.ok).toBe(false);
    if (!rConflict.ok) {
      expect(rConflict.code).toBe("SEAT_OCCUPIED");
    }

    // p1 can move from seat 0 to seat 2, freeing seat 0
    const rMove = selectSeat(seats, r1.value.players, "p1", 2);
    expect(rMove.ok).toBe(true);
    if (!rMove.ok) return;
    expect(rMove.value.seats[0]).toBeNull();
    expect(rMove.value.seats[2]).toBe("p1");
  });

  it("validates circular opponent-neighbour rule for 2, 3, 4, and 5 teams", () => {
    for (const teamCount of [2, 3, 4, 5]) {
      const teams = makeTeams(teamCount);
      const playersRes = assignTeamsBalanced(makePlayers(teamCount * 2), teams);
      expect(playersRes.ok).toBe(true);
      if (!playersRes.ok) continue;

      const seatingRes = buildAlternatingSeating(playersRes.value, teams);
      expect(seatingRes.ok).toBe(true);
      if (!seatingRes.ok) continue;

      const validation = validateCircularSeating(
        seatingRes.value.seats,
        seatingRes.value.players,
        teams
      );
      expect(validation.ok).toBe(true);
    }
  });

  it("rejects adjacent teammates including circular wraparound (first and last seat)", () => {
    const teams = makeTeams(2);
    const players: Player[] = [
      { id: "p1", name: "P1", teamId: "t1", seatIndex: 0 },
      { id: "p2", name: "P2", teamId: "t2", seatIndex: 1 },
      { id: "p3", name: "P3", teamId: "t2", seatIndex: 2 },
      { id: "p4", name: "P4", teamId: "t1", seatIndex: 3 },
    ];
    // Seats: [p1(t1), p2(t2), p3(t2), p4(t1)] -> p1 & p4 are neighbours AND p2 & p3 are neighbours
    const res = validateCircularSeating(["p1", "p2", "p3", "p4"], players, teams);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe("ADJACENT_TEAMMATES");
    }

    // Also test wraparound specifically: [p1(t1), p2(t2), p3(t1), p4(t2), p5(t1), p6(t1)] -> seat 0 & 5
    const sixPlayers: Player[] = [
      { id: "p1", name: "P1", teamId: "t1", seatIndex: 0 },
      { id: "p2", name: "P2", teamId: "t2", seatIndex: 1 },
      { id: "p3", name: "P3", teamId: "t1", seatIndex: 2 },
      { id: "p4", name: "P4", teamId: "t2", seatIndex: 3 },
      { id: "p5", name: "P5", teamId: "t2", seatIndex: 4 },
      { id: "p6", name: "P6", teamId: "t1", seatIndex: 5 },
    ];
    const wrapRes = validateCircularSeating(
      ["p1", "p2", "p3", "p4", "p5", "p6"],
      sixPlayers,
      teams
    );
    expect(wrapRes.ok).toBe(false);
  });

  it("prevents host from starting game when seating is invalid and locks seating once started", () => {
    let state = createGameState({
      players: [
        { id: "p1", name: "P1" },
        { id: "p2", name: "P2" },
        { id: "p3", name: "P3" },
        { id: "p4", name: "P4" },
      ],
      teams: [
        { id: "t1", name: "Team A" },
        { id: "t2", name: "Team B" },
      ],
    });

    state = (setPlayerTeam(state, "p1", "t1") as { ok: true; value: typeof state }).value;
    state = (setPlayerTeam(state, "p2", "t1") as { ok: true; value: typeof state }).value;
    state = (setPlayerTeam(state, "p3", "t2") as { ok: true; value: typeof state }).value;
    state = (setPlayerTeam(state, "p4", "t2") as { ok: true; value: typeof state }).value;

    // Invalid adjacent seats: p1(t1) at 0, p2(t1) at 1
    state = (setPlayerSeat(state, "p1", 0) as { ok: true; value: typeof state }).value;
    state = (setPlayerSeat(state, "p2", 1) as { ok: true; value: typeof state }).value;
    state = (setPlayerSeat(state, "p3", 2) as { ok: true; value: typeof state }).value;
    state = (setPlayerSeat(state, "p4", 3) as { ok: true; value: typeof state }).value;

    expect(lockSeatingAndStartGame(state).ok).toBe(false);

    // Fix seating: re-seat p1(t1)=0, p3(t2)=1, p2(t1)=2, p4(t2)=3
    let validState = createGameState({
      players: [
        { id: "p1", name: "P1" },
        { id: "p2", name: "P2" },
        { id: "p3", name: "P3" },
        { id: "p4", name: "P4" },
      ],
      teams: [
        { id: "t1", name: "Team A" },
        { id: "t2", name: "Team B" },
      ],
    });
    validState = (setPlayerTeam(validState, "p1", "t1") as { ok: true; value: typeof validState }).value;
    validState = (setPlayerTeam(validState, "p2", "t1") as { ok: true; value: typeof validState }).value;
    validState = (setPlayerTeam(validState, "p3", "t2") as { ok: true; value: typeof validState }).value;
    validState = (setPlayerTeam(validState, "p4", "t2") as { ok: true; value: typeof validState }).value;
    validState = (setPlayerSeat(validState, "p1", 0) as { ok: true; value: typeof validState }).value;
    validState = (setPlayerSeat(validState, "p3", 1) as { ok: true; value: typeof validState }).value;
    validState = (setPlayerSeat(validState, "p2", 2) as { ok: true; value: typeof validState }).value;
    validState = (setPlayerSeat(validState, "p4", 3) as { ok: true; value: typeof validState }).value;

    const started = lockSeatingAndStartGame(validState);
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    expect(started.value.seatingLocked).toBe(true);
    expect(setPlayerSeat(started.value, "p1", 1).ok).toBe(false);
  });
});

describe("Leader Election (SKILL.md §5, §25.1)", () => {
  const players: Player[] = [
    { id: "p1", name: "P1", teamId: "t1", seatIndex: 0 },
    { id: "p2", name: "P2", teamId: "t1", seatIndex: 2 },
    { id: "p3", name: "P3", teamId: "t2", seatIndex: 1 },
  ];

  it("elects highest-vote member and breaks ties deterministically with RNG", () => {
    let votes = castLeaderVote([], players[0]!, players[1]!, DEFAULT_ENGINE_CONFIG);
    expect(votes.ok).toBe(true);
    if (!votes.ok) return;

    const votes2 = castLeaderVote(votes.value, players[1]!, players[0]!, DEFAULT_ENGINE_CONFIG);
    expect(votes2.ok).toBe(true);
    if (!votes2.ok) return;

    const res1 = resolveTeamLeader("t1", ["p1", "p2"], votes2.value, createSeededRng(42));
    expect(res1.ok).toBe(true);
    if (!res1.ok) return;
    expect(res1.value.tiedCandidates).toEqual(["p1", "p2"]);
    expect(["p1", "p2"]).toContain(res1.value.leaderPlayerId);
  });

  it("rejects cross-team votes and respects configurable self-voting", () => {
    const cross = castLeaderVote([], players[0]!, players[2]!, DEFAULT_ENGINE_CONFIG);
    expect(cross.ok).toBe(false);

    const noSelf = castLeaderVote([], players[0]!, players[0]!, {
      ...DEFAULT_ENGINE_CONFIG,
      allowSelfVoteInLeaderElection: false,
    });
    expect(noSelf.ok).toBe(false);
    if (!noSelf.ok) {
      expect(noSelf.code).toBe("SELF_VOTE_DISALLOWED");
    }
  });
});

describe("Initial Dealer Selection (SKILL.md §6)", () => {
  const card = (rank: Card["rank"], suit: Card["suit"] = "hearts"): Card => ({
    id: `d1-${suit}-${rank}`,
    suit,
    rank,
    deckNumber: 1,
  });

  it("treats J, Q, K as invalid and Ace as highest valid card", () => {
    const deck: Card[] = [
      card("K", "spades"), // p1 invalid
      card("Q", "hearts"), // p2 invalid
      card("A", "clubs"),  // p3 highest valid
      card("10", "diamonds"), // p4 valid but lower
    ];
    const res = runDealerDrawRound(["p1", "p2", "p3", "p4"], deck);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.winnerPlayerId).toBe("p3");
    expect(res.value.draws[0]!.isValid).toBe(false);
    expect(res.value.draws[1]!.isValid).toBe(false);
  });

  it("redraws only tied players and selects clockwise starter", () => {
    const deck: Card[] = [
      card("10", "spades"),
      card("10", "hearts"),
      card("4", "clubs"),
      card("J", "diamonds"),
    ];
    const roundRes = runDealerDrawRound(["p1", "p2", "p3", "p4"], deck);
    expect(roundRes.ok).toBe(true);
    if (!roundRes.ok) return;
    expect(roundRes.value.winnerPlayerId).toBeNull();
    expect(roundRes.value.tiedPlayerIds).toEqual(["p1", "p2"]);

    const fullRes = selectInitialDealer(
      ["p1", "p2", "p3", "p4"],
      createSeededRng(12345),
      DEFAULT_ENGINE_CONFIG
    );
    expect(fullRes.ok).toBe(true);
    if (!fullRes.ok) return;
    expect(fullRes.value.startingSeatIndex).toBe(
      (fullRes.value.dealerSeatIndex + 1) % 4
    );
  });
});
