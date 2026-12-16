import { err, ok, type EngineResult, type Player, type Team } from "./types";

/**
 * Creates an empty seat array sized to the number of players.
 */
export function createEmptySeats(playerCount: number): (string | null)[] {
  return Array.from({ length: playerCount }, () => null);
}

/**
 * Allows a player to select or change their seat while the lobby is open.
 * Each seat can be occupied by at most one player.
 */
export function selectSeat(
  seats: readonly (string | null)[],
  players: readonly Player[],
  playerId: string,
  targetSeatIndex: number
): EngineResult<{ seats: (string | null)[]; players: Player[] }> {
  if (!Number.isInteger(targetSeatIndex) || targetSeatIndex < 0 || targetSeatIndex >= seats.length) {
    return err(
      "INVALID_SEAT_INDEX",
      `Seat index ${targetSeatIndex} is out of bounds (0–${seats.length - 1}).`
    );
  }

  const player = players.find((p) => p.id === playerId);
  if (!player) {
    return err("UNKNOWN_PLAYER", `Player "${playerId}" does not exist.`);
  }

  const currentOccupant = seats[targetSeatIndex];
  if (currentOccupant !== null && currentOccupant !== playerId) {
    return err(
      "SEAT_OCCUPIED",
      `Seat ${targetSeatIndex + 1} is already occupied by another player.`
    );
  }

  const nextSeats = seats.map((occupant, idx) => {
    if (idx === targetSeatIndex) return playerId;
    if (occupant === playerId) return null;
    return occupant;
  });

  const nextPlayers = players.map((p) =>
    p.id === playerId ? { ...p, seatIndex: targetSeatIndex } : p
  );

  return ok({ seats: nextSeats, players: nextPlayers });
}

/**
 * Validates the circular opponent-neighbour rule (SKILL.md §27):
 * - All seats must be occupied by unique players.
 * - For every seat i, left ((i - 1 + N) % N) and right ((i + 1) % N) neighbours
 *   must belong to opposing teams (teamId !== player.teamId).
 * - First (0) and last (N - 1) seats are neighbours.
 */
export function validateCircularSeating(
  seats: readonly (string | null)[],
  players: readonly Player[],
  teams: readonly Team[]
): EngineResult<readonly string[]> {
  const n = seats.length;
  if (n !== players.length || n < 2) {
    return err(
      "INVALID_SEAT_COUNT",
      "Number of seats must match total player count (at least 2)."
    );
  }

  const playerMap = new Map(players.map((p) => [p.id, p]));
  const teamMap = new Map(teams.map((t) => [t.id, t]));
  const seenPlayers = new Set<string>();

  for (let i = 0; i < n; i++) {
    const pid = seats[i];
    if (!pid) {
      return err(
        "EMPTY_SEAT",
        `Seat ${i + 1} is empty. All players must select a seat before starting.`
      );
    }
    if (seenPlayers.has(pid)) {
      return err(
        "DUPLICATE_SEATED_PLAYER",
        "A player cannot occupy multiple seats."
      );
    }
    const player = playerMap.get(pid);
    if (!player) {
      return err("UNKNOWN_PLAYER", `Seat ${i + 1} references unknown player.`);
    }
    if (!player.teamId) {
      return err(
        "UNASSIGNED_PLAYER",
        `Player "${player.name}" must be assigned to a team.`
      );
    }
    seenPlayers.add(pid);
  }

  for (let i = 0; i < n; i++) {
    const current = playerMap.get(seats[i]!)!;
    const leftIdx = (i - 1 + n) % n;
    const rightIdx = (i + 1) % n;
    const leftPlayer = playerMap.get(seats[leftIdx]!)!;
    const rightPlayer = playerMap.get(seats[rightIdx]!)!;

    if (leftPlayer.teamId === current.teamId) {
      const teamName = teamMap.get(current.teamId!)?.name ?? current.teamId;
      return err(
        "ADJACENT_TEAMMATES",
        `Invalid seating: "${current.name}" (Seat ${i + 1}) and "${leftPlayer.name}" (Seat ${leftIdx + 1}) are both on ${teamName} and cannot sit next to each other.`
      );
    }
    if (rightPlayer.teamId === current.teamId) {
      const teamName = teamMap.get(current.teamId!)?.name ?? current.teamId;
      return err(
        "ADJACENT_TEAMMATES",
        `Invalid seating: "${current.name}" (Seat ${i + 1}) and "${rightPlayer.name}" (Seat ${rightIdx + 1}) are both on ${teamName} and cannot sit next to each other.`
      );
    }
  }

  return ok(seats as readonly string[]);
}

/**
 * Generates a valid alternating seating arrangement for a set of already-teamed players.
 * Useful as a lobby helper or default suggestion.
 */
export function buildAlternatingSeating(
  players: readonly Player[],
  teams: readonly Team[]
): EngineResult<{ seats: string[]; players: Player[] }> {
  const sortedTeams = [...teams].sort((a, b) => a.teamIndex - b.teamIndex);
  const buckets = sortedTeams.map((t) =>
    players.filter((p) => p.teamId === t.id)
  );
  const firstLen = buckets[0]?.length ?? 0;
  if (firstLen === 0 || buckets.some((b) => b.length !== firstLen)) {
    return err(
      "UNEQUAL_TEAM_SIZES",
      "Cannot build alternating seating with unequal or empty teams."
    );
  }

  const seats: string[] = [];
  for (let round = 0; round < firstLen; round++) {
    for (const bucket of buckets) {
      seats.push(bucket[round]!.id);
    }
  }

  const seatIndexByPlayer = new Map(seats.map((pid, idx) => [pid, idx]));
  const updatedPlayers = players.map((p) => ({
    ...p,
    seatIndex: seatIndexByPlayer.get(p.id) ?? null,
  }));

  return ok({ seats, players: updatedPlayers });
}
