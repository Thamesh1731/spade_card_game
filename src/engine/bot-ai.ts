import { getLegalCards } from "./card-validation";
import { RANK_VALUES, TRUMP_SUIT } from "./deck";
import { pickRandomIndex } from "./shuffle";
import { resolveTrickWinner } from "./trick-resolution";
import type {
  BotDifficulty,
  Card,
  EngineConfig,
  Player,
  RngFn,
  Suit,
  Team,
  TeamBid,
  TrickPlay,
  TrickState,
} from "./types";

export interface BotPublicContext {
  readonly players: readonly Player[];
  readonly teams: readonly Team[];
  readonly seats: readonly (string | null)[];
  readonly currentRoundNumber: number;
  readonly currentRound: {
    readonly roundNumber: number;
    readonly deckCount: number;
    readonly bids: Readonly<Record<string, TeamBid>>;
    readonly tricks: readonly TrickState[];
    readonly currentTrickIndex: number;
    readonly teamTricksWon: Readonly<Record<string, number>>;
  } | null;
}

/**
 * Selects a teammate to vote for during Team Leader Election.
 * Respects `config.allowSelfVoteInLeaderElection`.
 */
export function chooseBotLeaderVote(params: {
  botPlayer: Player;
  players: readonly Player[];
  config: EngineConfig;
  difficulty: BotDifficulty;
  rng: RngFn;
}): string {
  const { botPlayer, players, config, difficulty, rng } = params;
  const eligible = players.filter(
    (p) =>
      p.teamId === botPlayer.teamId &&
      (config.allowSelfVoteInLeaderElection || p.id !== botPlayer.id)
  );

  if (eligible.length === 0) {
    return botPlayer.id;
  }

  if (difficulty === "easy") {
    return eligible[pickRandomIndex(eligible.length, rng)]!.id;
  }

  // Normal & Hard: prefer human teammates if present, otherwise deterministic lowest seatIndex
  const humanTeammate = eligible.find((p) => !p.isBot);
  if (humanTeammate) return humanTeammate.id;

  const sorted = [...eligible].sort(
    (a, b) => (a.seatIndex ?? 999) - (b.seatIndex ?? 999)
  );
  return sorted[0]!.id;
}

function estimateSingleHandTricks(
  hand: readonly Card[],
  difficulty: BotDifficulty
): number {
  const spades = hand.filter((c) => c.suit === TRUMP_SUIT);
  const nonSpades = hand.filter((c) => c.suit !== TRUMP_SUIT);

  if (difficulty === "easy") {
    const highCards = hand.filter(
      (c) => c.rank === "A" || c.rank === "K"
    ).length;
    return highCards * 0.7 + Math.floor(spades.length / 2) * 0.6;
  }

  let estimate = 0;
  for (const s of spades) {
    if (s.rank === "A") estimate += 1.0;
    else if (s.rank === "K") estimate += 0.85;
    else if (s.rank === "Q") estimate += 0.7;
    else if (s.rank === "J") estimate += 0.55;
    else estimate += 0.4;
  }

  for (const c of nonSpades) {
    if (c.rank === "A") estimate += 0.85;
    else if (c.rank === "K") estimate += 0.55;
    else if (c.rank === "Q" && difficulty === "hard") estimate += 0.25;
  }

  // Suit distribution bonus (voids/singletons help when holding Spades)
  if (spades.length > 0 && difficulty === "hard") {
    const suitCounts = new Map<Suit, number>();
    for (const c of nonSpades) {
      suitCounts.set(c.suit, (suitCounts.get(c.suit) ?? 0) + 1);
    }
    for (const s of ["hearts", "diamonds", "clubs"] as const) {
      const cnt = suitCounts.get(s) ?? 0;
      if (cnt === 0) estimate += 0.4;
      else if (cnt === 1) estimate += 0.2;
    }
  }

  return estimate;
}

/**
 * Computes a team-level collective bid for a bot team leader using ONLY
 * the bot's own hand and public round/team information.
 */
export function chooseBotBid(params: {
  botPlayerId: string;
  botHand: readonly Card[];
  publicContext: BotPublicContext;
  difficulty: BotDifficulty;
  rng: RngFn;
}): number {
  const { botPlayerId, botHand, publicContext, difficulty, rng } = params;
  const round = publicContext.currentRound;
  if (!round) return 0;

  const botPlayer = publicContext.players.find((p) => p.id === botPlayerId);
  const teamId = botPlayer?.teamId;
  const teamSize = Math.max(
    1,
    publicContext.players.filter((p) => p.teamId === teamId).length
  );

  const ownEstimate = estimateSingleHandTricks(botHand, difficulty);
  // Estimate teammates' average share (1 / totalTeams of remaining tricks, conservative)
  const totalTeams = Math.max(2, publicContext.teams.length);
  const partnerAvgShare =
    (round.roundNumber / (totalTeams * teamSize)) * (teamSize - 1);

  let rawBid = ownEstimate + partnerAvgShare;

  if (difficulty === "easy") {
    rawBid += (rng() - 0.5) * 1.2;
  } else if (difficulty === "hard") {
    // Factor in already-declared opponent bids to avoid reckless overbidding
    const declaredSum = Object.values(round.bids).reduce(
      (acc, b) => acc + (b.bidAmount ?? 0),
      0
    );
    if (declaredSum > round.roundNumber * 0.8) {
      rawBid *= 0.9;
    }
  }

  const rounded = Math.round(rawBid);
  return Math.max(0, Math.min(round.roundNumber, rounded));
}

function doesCardBeatPlay(
  candidate: Card,
  currentWinningPlay: TrickPlay,
  leadingSuit: Suit
): boolean {
  const candIsSpade = candidate.suit === TRUMP_SUIT;
  const winIsSpade = currentWinningPlay.card.suit === TRUMP_SUIT;

  if (candIsSpade && !winIsSpade) return true;
  if (!candIsSpade && winIsSpade) return false;
  if (candIsSpade && winIsSpade) {
    // Note: duplicate identical rank played later wins per SKILL.md §13!
    return RANK_VALUES[candidate.rank] >= RANK_VALUES[currentWinningPlay.card.rank];
  }
  // Neither is Spade
  if (candidate.suit !== leadingSuit) return false;
  return RANK_VALUES[candidate.rank] >= RANK_VALUES[currentWinningPlay.card.rank];
}

function sortByStrengthAsc(cards: readonly Card[]): Card[] {
  return [...cards].sort((a, b) => {
    const aTrump = a.suit === TRUMP_SUIT ? 1 : 0;
    const bTrump = b.suit === TRUMP_SUIT ? 1 : 0;
    if (aTrump !== bTrump) return aTrump - bTrump;
    return RANK_VALUES[a.rank] - RANK_VALUES[b.rank];
  });
}

/**
 * Selects a legal card for a bot using ONLY `botHand` and `publicContext`.
 * Never inspects opponents' private hands.
 */
export function chooseBotCard(params: {
  botPlayerId: string;
  botHand: readonly Card[];
  publicContext: BotPublicContext;
  difficulty: BotDifficulty;
  rng: RngFn;
}): Card {
  const { botPlayerId, botHand, publicContext, difficulty } = params;
  const round = publicContext.currentRound;
  if (!round) {
    throw new Error("Cannot choose bot card outside an active round.");
  }

  const activeTrick = round.tricks[round.currentTrickIndex];
  if (!activeTrick) {
    throw new Error("No active trick found.");
  }

  const legal = getLegalCards(botHand, activeTrick.leadingSuit);
  if (legal.length === 0) {
    throw new Error("Bot has no legal cards to play.");
  }
  if (legal.length === 1) {
    return legal[0]!;
  }

  const botPlayer = publicContext.players.find((p) => p.id === botPlayerId);
  const botTeamId = botPlayer?.teamId ?? "";
  const teamBid = round.bids[botTeamId]?.bidAmount ?? 0;
  const teamTricksWon = round.teamTricksWon[botTeamId] ?? 0;
  const teamNeedsTricks = teamTricksWon < teamBid;

  const sortedAsc = sortByStrengthAsc(legal);

  // Leading the trick
  if (activeTrick.plays.length === 0 || activeTrick.leadingSuit === null) {
    if (difficulty === "easy") {
      return sortedAsc[Math.floor(sortedAsc.length / 2)]!;
    }

    if (difficulty === "hard") {
      // Track publicly played cards to check if any non-spade Ace/master is safe to lead
      const playedKeys = new Set(
        round.tricks
          .flatMap((t) => t.plays)
          .map((p) => `${p.card.suit}-${p.card.rank}-${p.card.deckNumber}`)
      );
      void playedKeys;

      if (teamNeedsTricks) {
        // Lead highest non-spade if holding an Ace, otherwise save trumps and lead lowest
        const nonSpadeAce = sortedAsc.find(
          (c) => c.suit !== TRUMP_SUIT && c.rank === "A"
        );
        if (nonSpadeAce) return nonSpadeAce;
      }
    }

    return sortedAsc[0]!;
  }

  // Following in the trick
  const leadingSuit = activeTrick.leadingSuit;
  const currentWinRes = resolveTrickWinner(activeTrick.plays, leadingSuit);
  if (!currentWinRes.ok) {
    return sortedAsc[0]!;
  }

  const currentWinner = currentWinRes.value;
  const teammateWinning = currentWinner.winnerTeamId === botTeamId;

  // Easy: try to win with lowest winning card, else lowest card
  if (difficulty === "easy") {
    const winningCards = sortedAsc.filter((c) =>
      doesCardBeatPlay(c, currentWinner.winnerPlay, leadingSuit)
    );
    if (winningCards.length > 0 && teamNeedsTricks) {
      return winningCards[0]!;
    }
    return sortedAsc[0]!;
  }

  // Normal & Hard: team-aware play
  if (teammateWinning) {
    // Don't overtake a winning teammate — dump lowest legal card
    return sortedAsc[0]!;
  }

  // Opponent is currently winning
  if (teamNeedsTricks) {
    const winningCards = sortedAsc.filter((c) =>
      doesCardBeatPlay(c, currentWinner.winnerPlay, leadingSuit)
    );
    if (winningCards.length > 0) {
      // Play the cheapest card that wins the trick (avoiding wasting Ace if 10 wins)
      return winningCards[0]!;
    }
  }

  // Either team already met its bid or cannot beat the current winner -> dump lowest
  return sortedAsc[0]!;
}
