import { err, ok, type EngineResult, type Player, type Team } from "./types";

export const MIN_TEAMS = 2;
export const MAX_TEAMS = 5;

/**
 * Validates that there are 2–5 teams, every player is assigned to a valid team,
 * and all teams have equal player counts (>= 1).
 */
export function validateTeams(
  teams: readonly Team[],
  players: readonly Player[]
): EngineResult<{ teamSize: number; membersByTeam: Record<string, string[]> }> {
  if (teams.length < MIN_TEAMS || teams.length > MAX_TEAMS) {
    return err(
      "INVALID_TEAM_COUNT",
      `Game requires between ${MIN_TEAMS} and ${MAX_TEAMS} teams, got ${teams.length}.`
    );
  }

  const membersByTeam: Record<string, string[]> = {};
  for (const team of teams) {
    membersByTeam[team.id] = [];
  }

  for (const player of players) {
    if (!player.teamId) {
      return err(
        "UNASSIGNED_PLAYER",
        `Player "${player.name}" is not assigned to a team.`
      );
    }
    const list = membersByTeam[player.teamId];
    if (!list) {
      return err(
        "UNKNOWN_TEAM",
        `Player "${player.name}" references unknown team "${player.teamId}".`
      );
    }
    list.push(player.id);
  }

  const sizes = Object.values(membersByTeam).map((m) => m.length);
  const firstSize = sizes[0] ?? 0;
  if (firstSize === 0) {
    return err("EMPTY_TEAM", "Every team must have at least 1 player.");
  }

  for (const size of sizes) {
    if (size !== firstSize) {
      return err(
        "UNEQUAL_TEAM_SIZES",
        "All teams must have an equal number of players."
      );
    }
  }

  return ok({ teamSize: firstSize, membersByTeam });
}

/**
 * Assigns a player to a team (used during lobby team setup).
 */
export function assignPlayerToTeam(
  players: readonly Player[],
  teams: readonly Team[],
  playerId: string,
  teamId: string
): EngineResult<Player[]> {
  if (!teams.some((t) => t.id === teamId)) {
    return err("UNKNOWN_TEAM", `Team "${teamId}" does not exist.`);
  }
  const idx = players.findIndex((p) => p.id === playerId);
  if (idx === -1) {
    return err("UNKNOWN_PLAYER", `Player "${playerId}" does not exist.`);
  }
  const updated = players.map((p) =>
    p.id === playerId ? { ...p, teamId } : p
  );
  return ok(updated);
}

/**
 * Generates a balanced team assignment compatible with circular alternating seating
 * when using balanced/auto assignment (§25.3).
 */
export function assignTeamsBalanced(
  players: readonly Player[],
  teams: readonly Team[]
): EngineResult<Player[]> {
  if (teams.length < MIN_TEAMS || teams.length > MAX_TEAMS) {
    return err(
      "INVALID_TEAM_COUNT",
      `Game requires between ${MIN_TEAMS} and ${MAX_TEAMS} teams.`
    );
  }
  if (players.length === 0 || players.length % teams.length !== 0) {
    return err(
      "UNEQUAL_TEAM_SIZES",
      `Cannot evenly divide ${players.length} players into ${teams.length} teams.`
    );
  }

  const sortedTeams = [...teams].sort((a, b) => a.teamIndex - b.teamIndex);
  const updated = players.map((player, index) => ({
    ...player,
    teamId: sortedTeams[index % sortedTeams.length]!.id,
  }));

  return ok(updated);
}
