"use client";

import { useState } from "react";
import type { Card } from "@/engine";
import { BiddingPanel } from "@/components/bidding/BiddingPanel";
import { ConnectionBanner } from "@/components/layout/ConnectionBanner";
import { LandscapePromptOverlay } from "@/components/mobile/LandscapePromptOverlay";
import { useFullscreenLandscape } from "@/components/mobile/useFullscreenLandscape";
import { SUIT_SYMBOLS } from "@/components/playing-cards/card-assets";
import { PlayingCard } from "@/components/playing-cards/PlayingCard";
import { ScoreboardPanel } from "@/components/scoreboard/ScoreboardPanel";
import { ApiClientError, roomApi } from "@/lib/api/room-client";
import type { RealtimeConnectionStatus } from "@/lib/realtime/types";
import { getTeamTheme } from "@/lib/ui/team-colors";
import type { PublicGameView } from "@/server/realtime-broadcaster";

interface GameTableScreenProps {
  readonly roomId: string;
  readonly roomCode: string;
  readonly myPlayerId: string;
  readonly version: number;
  readonly publicState: PublicGameView;
  readonly privateHand: readonly Card[];
  readonly connectionStatus: RealtimeConnectionStatus;
  readonly onRecover: () => void;
}

export function GameTableScreen({
  roomId,
  roomCode,
  myPlayerId,
  version,
  publicState,
  privateHand,
  connectionStatus,
  onRecover,
}: GameTableScreenProps) {
  const [selectedCard, setSelectedCard] = useState<Card | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showScoreDrawer, setShowScoreDrawer] = useState(false);
  const [portraitDismissed, setPortraitDismissed] = useState(false);

  const {
    isFullscreen,
    isMobilePortrait,
    fallbackHint,
    enterFullscreenAndLandscape,
    exitFullscreen,
  } = useFullscreenLandscape();

  const round = publicState.currentRound;
  const activeTrick = round ? round.tricks[round.currentTrickIndex] : null;
  const mySeatIndex = publicState.seats.indexOf(myPlayerId);
  const totalSeats = publicState.seats.length;

  const isPlayingPhase = publicState.phase === "playing";
  const isMyTurn =
    isPlayingPhase &&
    activeTrick !== null &&
    activeTrick !== undefined &&
    activeTrick.status === "in_progress" &&
    activeTrick.currentTurnSeatIndex === mySeatIndex;

  const playerMap = new Map(publicState.players.map((p) => [p.id, p]));
  const teamMap = new Map(publicState.teams.map((t) => [t.id, t]));

  const handlePlaySelectedCard = async () => {
    if (!selectedCard || !isMyTurn) return;
    setError(null);
    setBusy(true);
    try {
      await roomApi.playCard({
        roomId,
        card: selectedCard,
        expectedVersion: version,
      });
      setSelectedCard(null);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to play card."
      );
    } finally {
      setBusy(false);
    }
  };

  // Compute opponent seats around the upper arc relative to mySeatIndex (anchored at bottom)
  const opponentOffsets = Array.from({ length: totalSeats }, (_, i) => i).filter(
    (seatIdx) => seatIdx !== mySeatIndex
  );

  return (
    <div className="felt-surface flex h-[100dvh] w-full flex-col overflow-hidden">
      <LandscapePromptOverlay
        visible={isMobilePortrait && !portraitDismissed}
        fallbackHint={fallbackHint}
        onEnterFullscreen={enterFullscreenAndLandscape}
        onContinueAnyway={() => setPortraitDismissed(true)}
      />

      {/* Compact Top HUD */}
      <header className="casino-panel z-20 flex shrink-0 items-center justify-between gap-2 px-3 py-1.5 text-xs sm:px-4 sm:py-2">
        <div className="flex items-center gap-2 sm:gap-3">
          <span className="font-mono font-bold text-amber-300">{roomCode}</span>
          <span className="rounded-md bg-white/10 px-2 py-0.5 font-semibold text-white">
            R{publicState.currentRoundNumber}/13
          </span>
          {round && (
            <span className="hidden rounded-md bg-white/10 px-2 py-0.5 text-slate-200 sm:inline">
              {round.deckCount} {round.deckCount === 1 ? "Deck" : "Decks"}
            </span>
          )}
          {activeTrick?.leadingSuit && (
            <span className="rounded-md border border-amber-400/40 bg-amber-500/15 px-2 py-0.5 font-semibold text-amber-200">
              Lead: {SUIT_SYMBOLS[activeTrick.leadingSuit]}{" "}
              <span className="capitalize">{activeTrick.leadingSuit}</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <ConnectionBanner status={connectionStatus} onReconnect={onRecover} />
          <button
            type="button"
            onClick={() => setShowScoreDrawer((v) => !v)}
            className="rounded-lg border border-white/15 bg-white/10 px-2.5 py-1 text-xs font-medium text-white lg:hidden"
          >
            Scores
          </button>
          <button
            type="button"
            onClick={isFullscreen ? exitFullscreen : enterFullscreenAndLandscape}
            className="rounded-lg border border-amber-400/35 bg-amber-500/15 px-2.5 py-1 text-xs font-medium text-amber-200 hover:bg-amber-500/25"
          >
            {isFullscreen ? "Exit Full" : "Full Screen"}
          </button>
        </div>
      </header>

      {/* Main Content: Table + Desktop Scoreboard */}
      <div className="relative flex min-h-0 flex-1">
        {/* Table Area */}
        <div className="relative flex min-w-0 flex-1 flex-col justify-between p-2 sm:p-4">
          {/* Opponents Row / Arc */}
          <div className="flex flex-wrap items-start justify-center gap-2 sm:gap-3">
            {opponentOffsets.map((seatIdx) => {
              const pid = publicState.seats[seatIdx];
              const player = pid ? playerMap.get(pid) : undefined;
              const team = player?.teamId ? teamMap.get(player.teamId) : undefined;
              const theme = team ? getTeamTheme(team.teamIndex) : null;
              const isLeader = team?.leaderPlayerId === pid;
              const isDealer = round?.dealerSeatIndex === seatIdx;
              const isStarter = round?.startingSeatIndex === seatIdx;
              const isTurn =
                isPlayingPhase &&
                activeTrick?.currentTurnSeatIndex === seatIdx;
              const cardCount = pid ? (round?.handCounts[pid] ?? 0) : 0;

              return (
                <div
                  key={seatIdx}
                  className={`casino-panel flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-xs transition ${
                    isTurn
                      ? "border-amber-400 ring-2 ring-amber-400/70"
                      : "border-white/15"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1">
                      <span className="max-w-[90px] truncate font-semibold text-white">
                        {player?.name ?? `Seat ${seatIdx + 1}`}
                      </span>
                      {player?.isBot && (
                        <span
                          title={`AI Bot (${player.botDifficulty ?? "normal"})`}
                          className="rounded bg-sky-500/25 px-1 text-[9px] font-bold text-sky-300"
                        >
                          AI
                        </span>
                      )}
                      {!player?.isBot && player?.botTakeoverActive && (
                        <span
                          title="Temporary AI Takeover"
                          className="rounded bg-amber-500/25 px-1 text-[9px] font-bold text-amber-300"
                        >
                          AI Takeover
                        </span>
                      )}
                      {isLeader && (
                        <span title="Team Leader" className="text-amber-300">
                          ★
                        </span>
                      )}
                      {isDealer && (
                        <span className="rounded bg-amber-500 px-1 text-[9px] font-bold text-slate-950">
                          D
                        </span>
                      )}
                      {isStarter && (
                        <span className="rounded bg-emerald-500 px-1 text-[9px] font-bold text-slate-950">
                          S
                        </span>
                      )}
                    </div>
                    {team && theme && (
                      <span
                        className={`inline-block rounded-full px-1.5 py-0.5 text-[10px] ${theme.badgeBg} ${theme.badgeText}`}
                      >
                        {team.name}
                      </span>
                    )}
                  </div>
                  {cardCount > 0 && (
                    <div className="flex items-center gap-1">
                      <PlayingCard faceDown size="xs" />
                      <span className="font-mono text-[11px] text-slate-300">
                        ×{cardCount}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Center Trick / Bidding Area */}
          <div className="my-auto flex flex-col items-center justify-center py-2">
            {publicState.phase === "bidding" ? (
              <BiddingPanel
                roomId={roomId}
                myPlayerId={myPlayerId}
                version={version}
                publicState={publicState}
              />
            ) : activeTrick ? (
              <div className="flex flex-col items-center gap-2">
                <div className="flex min-h-[110px] items-center justify-center gap-2 rounded-3xl border border-amber-400/25 bg-black/25 px-4 py-3 sm:min-h-[140px] sm:gap-4 sm:px-8">
                  {activeTrick.plays.length === 0 ? (
                    <span className="text-xs text-emerald-100/70 sm:text-sm">
                      Trick {activeTrick.trickNumber} — Waiting for opening card
                    </span>
                  ) : (
                    activeTrick.plays.map((play) => {
                      const p = playerMap.get(play.playerId);
                      return (
                        <div
                          key={`${play.playOrder}-${play.card.id}`}
                          className="flex flex-col items-center gap-1"
                        >
                          <PlayingCard card={play.card} size="sm" />
                          <span className="max-w-[70px] truncate text-[10px] font-medium text-slate-200">
                            {p?.name ?? "Player"}
                          </span>
                        </div>
                      );
                    })
                  )}
                </div>

                {activeTrick.winnerPlayerId && (
                  <p className="rounded-full bg-amber-500/20 px-3 py-1 text-xs font-semibold text-amber-200">
                    Trick won by{" "}
                    {playerMap.get(activeTrick.winnerPlayerId)?.name ?? "Player"}
                  </p>
                )}
              </div>
            ) : null}
          </div>

          {/* Bottom Player Hand & Play Controls */}
          <div className="flex flex-col items-center gap-1.5 pb-1">
            {error && (
              <div className="rounded-lg border border-rose-500/50 bg-rose-950/85 px-3 py-1 text-xs text-rose-200">
                {error}
              </div>
            )}

            <div className="flex w-full max-w-4xl items-center justify-between gap-2 px-1">
              <div className="flex items-center gap-2 text-xs">
                <span
                  className={`rounded-full px-2.5 py-0.5 font-semibold ${
                    isMyTurn
                      ? "bg-amber-500 text-slate-950"
                      : "bg-black/45 text-slate-300"
                  }`}
                >
                  {isMyTurn
                    ? "Your Turn to Play"
                    : publicState.phase === "bidding"
                      ? "Bidding Phase"
                      : (() => {
                          const turnPid = activeTrick
                            ? publicState.seats[activeTrick.currentTurnSeatIndex]
                            : null;
                          const turnPlayer = turnPid
                            ? playerMap.get(turnPid)
                            : undefined;
                          if (
                            turnPlayer &&
                            (turnPlayer.isBot || turnPlayer.botTakeoverActive)
                          ) {
                            return `Bot (${turnPlayer.name}) is thinking...`;
                          }
                          return "Waiting for Turn...";
                        })()}
                </span>
              </div>

              {isMyTurn && (
                <button
                  type="button"
                  disabled={!selectedCard || busy}
                  onClick={handlePlaySelectedCard}
                  className="rounded-xl bg-amber-500 px-4 py-1.5 text-xs font-bold text-slate-950 shadow-lg transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-40 sm:px-5 sm:py-2 sm:text-sm"
                >
                  {busy
                    ? "Playing..."
                    : selectedCard
                      ? `Play ${selectedCard.rank}${SUIT_SYMBOLS[selectedCard.suit]}`
                      : "Select a Card"}
                </button>
              )}
            </div>

            {/* Player Hand Tray */}
            <div className="no-scrollbar flex w-full max-w-4xl items-end justify-start gap-1.5 overflow-x-auto px-2 pt-3 sm:justify-center sm:gap-2">
              {privateHand.map((card) => {
                const isSelected = selectedCard?.id === card.id;
                return (
                  <PlayingCard
                    key={card.id}
                    card={card}
                    size="md"
                    selected={isSelected}
                    disabled={!isMyTurn || busy}
                    onClick={() =>
                      setSelectedCard((prev) =>
                        prev?.id === card.id ? null : card
                      )
                    }
                  />
                );
              })}
            </div>
          </div>
        </div>

        {/* Desktop Sidebar Scoreboard */}
        <aside className="hidden w-72 shrink-0 border-l border-amber-400/20 bg-black/25 p-3 lg:block">
          <ScoreboardPanel publicState={publicState} />
        </aside>

        {/* Mobile/Tablet Scoreboard Drawer */}
        {showScoreDrawer && (
          <div className="absolute right-2 top-2 z-30 w-72 lg:hidden">
            <ScoreboardPanel publicState={publicState} compact />
          </div>
        )}
      </div>
    </div>
  );
}
