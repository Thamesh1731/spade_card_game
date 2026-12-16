/**
 * Core types and configuration for the custom multiplayer team-based card game engine.
 * Pure TypeScript — zero UI or database dependencies.
 */

export type Suit = "spades" | "hearts" | "diamonds" | "clubs";

export type Rank =
  | "2"
  | "3"
  | "4"
  | "5"
  | "6"
  | "7"
  | "8"
  | "9"
  | "10"
  | "J"
  | "Q"
  | "K"
  | "A";

export interface Card {
  /** Unique physical copy identifier, e.g. "d1-spades-A". */
  readonly id: string;
  readonly suit: Suit;
  readonly rank: Rank;
  /** 1-based deck number distinguishing identical cards when multiple decks are used. */
  readonly deckNumber: number;
}

/** Injected RNG returning a floating-point number in [0, 1). */
export type RngFn = () => number;

/**
 * Configurable options for the 7 unspecified rules in SKILL.md Section 25.
 * Kept isolated here so defaults can be changed without altering core mechanics.
 */
export interface EngineConfig {
  /** §25.1: Whether a player can vote for themselves during team leader election. */
  readonly allowSelfVoteInLeaderElection: boolean;
  /** §25.2: Policy when every player draws an invalid J, Q, or K in initial dealer selection. */
  readonly allInvalidDealerDrawPolicy: "redraw_all";
  /** §25.3: Initial team assignment mode in lobby. */
  readonly teamAssignmentMode: "manual" | "host" | "balanced";
  /** §25.4: Who receives the dealer's first dealt card. */
  readonly firstDealtCardRecipient: "clockwise_of_dealer" | "dealer";
  /** §25.5: Policy when 2+ teams tie for highest cumulative score after Round 13. */
  readonly finalScoreTiePolicy: "shared_win" | "require_resolution";
  /** §25.6: Policy when a player permanently disconnects mid-game. */
  readonly disconnectPolicy: "wait_indefinitely" | "temporary_bot_takeover";
  /** Grace period in seconds before temporary bot takeover activates on disconnect. */
  readonly disconnectGracePeriodSeconds: number;
  /** §25.7: Whether a team leader can modify a submitted bid before the bidding phase closes. */
  readonly allowBidModificationBeforeClose: boolean;
}

export const DEFAULT_ENGINE_CONFIG: EngineConfig = {
  allowSelfVoteInLeaderElection: true,
  allInvalidDealerDrawPolicy: "redraw_all",
  teamAssignmentMode: "manual",
  firstDealtCardRecipient: "clockwise_of_dealer",
  finalScoreTiePolicy: "shared_win",
  disconnectPolicy: "wait_indefinitely",
  disconnectGracePeriodSeconds: 20,
  allowBidModificationBeforeClose: false,
};

export type BotDifficulty = "easy" | "normal" | "hard";

export interface Player {
  readonly id: string;
  readonly name: string;
  readonly teamId: string | null;
  readonly seatIndex: number | null;
  readonly isBot?: boolean;
  readonly botDifficulty?: BotDifficulty | null;
  readonly botTakeoverActive?: boolean;
  readonly isConnected?: boolean;
  readonly lastSeenAt?: string;
}

export interface Team {
  readonly id: string;
  readonly name: string;
  readonly teamIndex: number;
  readonly leaderPlayerId: string | null;
  readonly cumulativeScore: number;
}

export interface LeaderVote {
  readonly teamId: string;
  readonly voterPlayerId: string;
  readonly candidatePlayerId: string;
}

export interface DealerDrawEntry {
  readonly playerId: string;
  readonly card: Card;
  readonly isValid: boolean;
  readonly rankValue: number;
}

export interface TeamBid {
  readonly teamId: string;
  readonly bidOrderIndex: number;
  readonly bidAmount: number | null;
  readonly submittedByPlayerId: string | null;
}

export interface TrickPlay {
  readonly playOrder: number;
  readonly playerId: string;
  readonly teamId: string;
  readonly seatIndex: number;
  readonly card: Card;
}

export interface TrickState {
  readonly trickNumber: number;
  readonly startingSeatIndex: number;
  readonly currentTurnSeatIndex: number;
  readonly leadingSuit: Suit | null;
  readonly plays: readonly TrickPlay[];
  readonly winnerPlayerId: string | null;
  readonly winnerTeamId: string | null;
  readonly status: "in_progress" | "completed";
}

export interface RoundTeamScore {
  readonly teamId: string;
  readonly bid: number;
  readonly tricksWon: number;
  readonly roundScore: number;
  readonly cumulativeScoreAfter: number;
}

export interface RoundState {
  readonly roundNumber: number;
  readonly deckCount: number;
  readonly dealerSeatIndex: number;
  readonly startingSeatIndex: number;
  readonly status: "bidding" | "playing" | "completed";
  readonly biddingTeamOrder: readonly string[];
  readonly currentBiddingTeamIndex: number;
  readonly bids: Readonly<Record<string, TeamBid>>;
  readonly hands: Readonly<Record<string, readonly Card[]>>;
  readonly tricks: readonly TrickState[];
  readonly currentTrickIndex: number;
  readonly teamTricksWon: Readonly<Record<string, number>>;
  readonly scores: readonly RoundTeamScore[];
}

export type GamePhase =
  | "team_setup"
  | "leader_election"
  | "dealer_selection"
  | "bidding"
  | "playing"
  | "completed";

export interface GameState {
  readonly config: EngineConfig;
  readonly phase: GamePhase;
  readonly players: readonly Player[];
  readonly teams: readonly Team[];
  /** Seat slots indexed 0..N-1; value is playerId or null while in lobby. */
  readonly seats: readonly (string | null)[];
  readonly seatingLocked: boolean;
  readonly leaderVotes: readonly LeaderVote[];
  readonly dealerSelectionHistory: readonly (readonly DealerDrawEntry[])[];
  readonly currentRoundNumber: number;
  readonly currentRound: RoundState | null;
  readonly completedRounds: readonly RoundState[];
  readonly winnerTeamIds: readonly string[];
}

export type EngineResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly code: string; readonly message: string };

export function ok<T>(value: T): EngineResult<T> {
  return { ok: true, value };
}

export function err<T = never>(code: string, message: string): EngineResult<T> {
  return { ok: false, code, message };
}
