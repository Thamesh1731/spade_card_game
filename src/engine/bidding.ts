import {
  err,
  ok,
  type EngineConfig,
  type EngineResult,
  type Player,
  type Team,
  type TeamBid,
} from "./types";

/**
 * Computes the clockwise bidding order of teams for a round:
 * 1. The team containing `startingSeatIndex` bids first.
 * 2. Continue clockwise around the table, recording each team in order of first appearance.
 */
export function getBiddingTeamOrder(
  seatedPlayers: readonly Player[],
  startingSeatIndex: number
): EngineResult<string[]> {
  const n = seatedPlayers.length;
  if (n === 0 || startingSeatIndex < 0 || startingSeatIndex >= n) {
    return err("INVALID_SEAT", "Starting seat index is out of bounds.");
  }

  const order: string[] = [];
  const seen = new Set<string>();

  for (let step = 0; step < n; step++) {
    const idx = (startingSeatIndex + step) % n;
    const player = seatedPlayers[idx]!;
    if (!player.teamId) {
      return err(
        "UNASSIGNED_PLAYER",
        `Seated player "${player.name}" has no team.`
      );
    }
    if (!seen.has(player.teamId)) {
      seen.add(player.teamId);
      order.push(player.teamId);
    }
  }

  return ok(order);
}

export interface ValidateBidParams {
  readonly team: Team;
  readonly playerId: string;
  readonly bidAmount: number;
  readonly roundNumber: number;
  readonly expectedTeamId: string;
  readonly existingBid: TeamBid | undefined;
  readonly config: EngineConfig;
}

/**
 * Validates a team leader's bid submission:
 * - Only the elected team leader may submit the team's bid.
 * - Must be the team's turn (unless modifying an already-submitted bid when §25.7 allows it).
 * - Bid must be an integer between 0 and `roundNumber` inclusive.
 * - Total bids across teams may exceed, equal, or fall below `roundNumber`.
 */
export function validateBid(params: ValidateBidParams): EngineResult<number> {
  const {
    team,
    playerId,
    bidAmount,
    roundNumber,
    expectedTeamId,
    existingBid,
    config,
  } = params;

  if (!team.leaderPlayerId || team.leaderPlayerId !== playerId) {
    return err(
      "NOT_TEAM_LEADER",
      "Only the elected team leader can declare the team's bid."
    );
  }

  const isModification = existingBid !== undefined && existingBid.bidAmount !== null;
  if (isModification && !config.allowBidModificationBeforeClose) {
    return err(
      "BID_ALREADY_SUBMITTED",
      `Team "${team.name}" has already submitted its bid.`
    );
  }

  if (!isModification && team.id !== expectedTeamId) {
    return err(
      "OUT_OF_TURN_BID",
      `It is not team "${team.name}"'s turn to bid.`
    );
  }

  if (!Number.isInteger(bidAmount)) {
    return err("INVALID_BID_VALUE", "Bid must be a whole integer.");
  }

  if (bidAmount < 0 || bidAmount > roundNumber) {
    return err(
      "BID_OUT_OF_RANGE",
      `Bid must be between 0 and ${roundNumber} for Round ${roundNumber}.`
    );
  }

  return ok(bidAmount);
}
