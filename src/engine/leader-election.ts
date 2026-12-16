import { pickRandomIndex } from "./shuffle";
import {
  err,
  ok,
  type EngineConfig,
  type EngineResult,
  type LeaderVote,
  type Player,
  type RngFn,
} from "./types";

/**
 * Records a player's vote for their team's leader.
 * Enforces same-team voting and configurable self-voting (§25.1).
 */
export function castLeaderVote(
  existingVotes: readonly LeaderVote[],
  voter: Player,
  candidate: Player,
  config: EngineConfig
): EngineResult<LeaderVote[]> {
  if (!voter.teamId || !candidate.teamId) {
    return err(
      "UNASSIGNED_PLAYER",
      "Both voter and candidate must belong to a team."
    );
  }
  if (voter.teamId !== candidate.teamId) {
    return err(
      "CROSS_TEAM_VOTE",
      "Players can only vote for a member of their own team."
    );
  }
  if (!config.allowSelfVoteInLeaderElection && voter.id === candidate.id) {
    return err(
      "SELF_VOTE_DISALLOWED",
      "Players are not allowed to vote for themselves."
    );
  }
  if (existingVotes.some((v) => v.voterPlayerId === voter.id)) {
    return err(
      "ALREADY_VOTED",
      `Player "${voter.name}" has already submitted a leader vote.`
    );
  }

  return ok([
    ...existingVotes,
    {
      teamId: voter.teamId,
      voterPlayerId: voter.id,
      candidatePlayerId: candidate.id,
    },
  ]);
}

export interface LeaderElectionResolution {
  readonly teamId: string;
  readonly leaderPlayerId: string;
  readonly voteCounts: Readonly<Record<string, number>>;
  readonly tiedCandidates: readonly string[];
}

/**
 * Resolves the elected leader for a single team once all team members have voted.
 * Breaks ties on the server using the injected RNG.
 */
export function resolveTeamLeader(
  teamId: string,
  teamPlayerIds: readonly string[],
  votes: readonly LeaderVote[],
  rng: RngFn
): EngineResult<LeaderElectionResolution> {
  if (teamPlayerIds.length === 0) {
    return err("EMPTY_TEAM", "Team has no players.");
  }

  const teamVotes = votes.filter((v) => v.teamId === teamId);
  const voterSet = new Set(teamVotes.map((v) => v.voterPlayerId));

  for (const pid of teamPlayerIds) {
    if (!voterSet.has(pid)) {
      return err(
        "INCOMPLETE_VOTES",
        `Not all members of team "${teamId}" have voted yet.`
      );
    }
  }

  const voteCounts: Record<string, number> = {};
  for (const pid of teamPlayerIds) {
    voteCounts[pid] = 0;
  }

  for (const vote of teamVotes) {
    if (voteCounts[vote.candidatePlayerId] === undefined) {
      return err(
        "INVALID_CANDIDATE",
        `Vote candidate "${vote.candidatePlayerId}" is not on team "${teamId}".`
      );
    }
    voteCounts[vote.candidatePlayerId]! += 1;
  }

  let maxVotes = -1;
  let tiedCandidates: string[] = [];
  for (const pid of teamPlayerIds) {
    const count = voteCounts[pid]!;
    if (count > maxVotes) {
      maxVotes = count;
      tiedCandidates = [pid];
    } else if (count === maxVotes) {
      tiedCandidates.push(pid);
    }
  }

  const chosenIndex =
    tiedCandidates.length === 1 ? 0 : pickRandomIndex(tiedCandidates.length, rng);
  const leaderPlayerId = tiedCandidates[chosenIndex]!;

  return ok({
    teamId,
    leaderPlayerId,
    voteCounts,
    tiedCandidates,
  });
}
