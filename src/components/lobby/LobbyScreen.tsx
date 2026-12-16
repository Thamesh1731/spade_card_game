"use client";

import { useMemo, useState } from "react";
import { validateCircularSeating, validateTeams, type BotDifficulty } from "@/engine";
import { ConnectionBanner } from "@/components/layout/ConnectionBanner";
import { CircularSeatPicker } from "@/components/seating/CircularSeatPicker";
import { ApiClientError, roomApi } from "@/lib/api/room-client";
import type { RealtimeConnectionStatus } from "@/lib/realtime/types";
import { getTeamTheme } from "@/lib/ui/team-colors";
import type { PublicGameView } from "@/server/realtime-broadcaster";

interface LobbyScreenProps {
  readonly roomId: string;
  readonly roomCode: string;
  readonly hostUserId: string;
  readonly currentUserId: string;
  readonly myPlayerId: string;
  readonly version: number;
  readonly publicState: PublicGameView;
  readonly connectionStatus: RealtimeConnectionStatus;
  readonly onlineUserIds: readonly string[];
  readonly onRecover: () => void;
  readonly onLeftRoom: () => void;
}

export function LobbyScreen({
  roomId,
  roomCode,
  hostUserId,
  currentUserId,
  myPlayerId,
  version,
  publicState,
  connectionStatus,
  onlineUserIds,
  onRecover,
  onLeftRoom,
}: LobbyScreenProps) {
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [botDifficulty, setBotDifficulty] = useState<BotDifficulty>("normal");
  const [selectedBotId, setSelectedBotId] = useState<string | null>(null);

  const isHost = hostUserId === currentUserId;
  const myPlayer = publicState.players.find((p) => p.id === myPlayerId);

  const validation = useMemo(() => {
    const teamRes = validateTeams(publicState.teams, publicState.players);
    if (!teamRes.ok) {
      return { valid: false, reason: teamRes.message };
    }
    const seatRes = validateCircularSeating(
      publicState.seats,
      publicState.players,
      publicState.teams
    );
    if (!seatRes.ok) {
      return { valid: false, reason: seatRes.message };
    }
    return {
      valid: true,
      reason: "Teams are balanced and circular opponent-neighbour rule is satisfied.",
    };
  }, [publicState.teams, publicState.players, publicState.seats]);

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(roomCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be unavailable in insecure contexts
    }
  };

  const runAction = async (fn: () => Promise<unknown>) => {
    setError(null);
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Action failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="felt-surface min-h-[100dvh] px-3 py-4 sm:px-6 sm:py-6">
      <div className="mx-auto max-w-6xl space-y-4">
        {/* Top Bar */}
        <header className="casino-panel flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3">
          <div className="flex items-center gap-3">
            <h1 className="text-lg font-bold text-white sm:text-xl">
              Lobby <span className="text-amber-400">·</span>{" "}
              <span className="font-mono tracking-widest text-amber-300">
                {roomCode}
              </span>
            </h1>
            <button
              type="button"
              onClick={handleCopyCode}
              className="rounded-lg border border-amber-400/40 bg-amber-500/15 px-2.5 py-1 text-xs font-medium text-amber-200 transition hover:bg-amber-500/25"
            >
              {copied ? "Copied!" : "Copy Code"}
            </button>
          </div>
          <div className="flex items-center gap-3">
            <ConnectionBanner status={connectionStatus} onReconnect={onRecover} />
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                runAction(async () => {
                  await roomApi.leaveRoom(roomId);
                  onLeftRoom();
                })
              }
              className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10"
            >
              Leave
            </button>
          </div>
        </header>

        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-950/80 px-4 py-2.5 text-sm text-rose-200">
            {error}
          </div>
        )}

        <div className="grid gap-5 lg:grid-cols-12">
          {/* Left: Teams & Players */}
          <section className="casino-panel space-y-4 rounded-2xl p-4 lg:col-span-5">
            <div>
              <h2 className="text-sm font-semibold uppercase tracking-wider text-amber-300">
                Choose Your Team
              </h2>
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {publicState.teams.map((team) => {
                  const theme = getTeamTheme(team.teamIndex);
                  const isMine = myPlayer?.teamId === team.id;
                  const members = publicState.players.filter(
                    (p) => p.teamId === team.id
                  );
                  return (
                    <button
                      key={team.id}
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        runAction(() =>
                          roomApi.assignTeam({
                            roomId,
                            teamId: team.id,
                            targetPlayerId: selectedBotId ?? undefined,
                            expectedVersion: version,
                          })
                        )
                      }
                      className={`rounded-xl border p-2.5 text-left transition ${
                        isMine
                          ? `${theme.border} ${theme.badgeBg} ring-1 ring-amber-400/40`
                          : "border-white/15 bg-black/30 hover:bg-white/10"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className={`text-xs font-bold ${theme.badgeText}`}>
                          {team.name}
                        </span>
                        <span className="text-[11px] text-slate-300">
                          {members.length}
                        </span>
                      </div>
                      <p className="mt-1 truncate text-[11px] text-slate-300">
                        {members.length > 0
                          ? members.map((m) => m.name).join(", ")
                          : "Empty"}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Host AI Bot Controls */}
            {isHost && (
              <div className="rounded-xl border border-sky-400/25 bg-sky-950/30 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-sky-300">
                    AI Bot Players
                  </span>
                  <div className="flex gap-1">
                    {(["easy", "normal", "hard"] as const).map((diff) => (
                      <button
                        key={diff}
                        type="button"
                        onClick={() => setBotDifficulty(diff)}
                        className={`rounded px-2 py-0.5 text-[10px] font-semibold capitalize transition ${
                          botDifficulty === diff
                            ? "bg-sky-400 text-slate-950"
                            : "bg-white/10 text-slate-300 hover:bg-white/20"
                        }`}
                      >
                        {diff}
                      </button>
                    ))}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    runAction(() =>
                      roomApi.addBot({ roomId, difficulty: botDifficulty })
                    )
                  }
                  className="mt-2 w-full rounded-lg border border-sky-400/40 bg-sky-500/20 py-1.5 text-xs font-semibold text-sky-200 transition hover:bg-sky-500/30"
                >
                  + Add {botDifficulty.toUpperCase()} AI Bot
                </button>
                {selectedBotId && (
                  <p className="mt-1.5 text-[11px] text-amber-200">
                    Placing selected bot — click any open seat on the table or a
                    team above.
                  </p>
                )}
              </div>
            )}

            <div>
              <h2 className="text-sm font-semibold uppercase tracking-wider text-amber-300">
                Players ({publicState.players.length})
              </h2>
              <ul className="mt-2 max-h-56 space-y-1.5 overflow-y-auto pr-1">
                {publicState.players.map((player) => {
                  const team = publicState.teams.find(
                    (t) => t.id === player.teamId
                  );
                  const theme = team ? getTeamTheme(team.teamIndex) : null;
                  const isBotSelected = selectedBotId === player.id;
                  return (
                    <li
                      key={player.id}
                      className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
                        isBotSelected
                          ? "border-sky-400 bg-sky-950/50"
                          : "border-white/10 bg-black/30"
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span className="truncate font-medium text-white">
                          {player.name}
                          {player.id === myPlayerId && (
                            <span className="ml-1 text-amber-300">(You)</span>
                          )}
                        </span>
                        {player.isBot && (
                          <span className="shrink-0 rounded bg-sky-500/25 px-1.5 py-0.5 text-[10px] font-bold text-sky-300">
                            AI · {player.botDifficulty ?? "normal"}
                          </span>
                        )}
                        {player.seatIndex !== null && (
                          <span className="shrink-0 rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-slate-300">
                            Seat {player.seatIndex + 1}
                          </span>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {isHost && player.isBot && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedBotId(isBotSelected ? null : player.id)
                              }
                              className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-sky-200 hover:bg-white/20"
                            >
                              {isBotSelected ? "Done" : "Seat/Team"}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                runAction(() =>
                                  roomApi.removeBot({
                                    roomId,
                                    playerId: player.id,
                                  })
                                )
                              }
                              className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] text-rose-200 hover:bg-rose-500/35"
                            >
                              Remove
                            </button>
                          </>
                        )}
                        {team && theme ? (
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${theme.badgeBg} ${theme.badgeText}`}
                          >
                            {team.name}
                          </span>
                        ) : (
                          <span className="text-[11px] text-slate-400">
                            Unassigned
                          </span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>

            {/* Validation Status & Start Button */}
            <div
              className={`rounded-xl border p-3 text-xs ${
                validation.valid
                  ? "border-emerald-400/40 bg-emerald-950/60 text-emerald-200"
                  : "border-amber-400/40 bg-amber-950/60 text-amber-200"
              }`}
            >
              <p className="font-semibold">
                {validation.valid
                  ? "Seating Valid — Ready to Start"
                  : "Seating / Team Check"}
              </p>
              <p className="mt-0.5 opacity-90">{validation.reason}</p>
            </div>

            {isHost ? (
              <button
                type="button"
                disabled={busy || !validation.valid}
                onClick={() =>
                  runAction(() =>
                    roomApi.startGame({ roomId, expectedVersion: version })
                  )
                }
                className="w-full rounded-xl bg-amber-500 py-3 text-sm font-bold text-slate-950 transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {busy ? "Starting..." : "Lock Seats & Start Game"}
              </button>
            ) : (
              <p className="text-center text-xs text-slate-300">
                Waiting for host to start the game once seating is valid.
              </p>
            )}
          </section>

          {/* Right: Interactive Circular Seating */}
          <section className="casino-panel flex flex-col items-center justify-center rounded-2xl p-4 lg:col-span-7">
            <CircularSeatPicker
              seats={publicState.seats}
              players={publicState.players}
              teams={publicState.teams}
              myPlayerId={myPlayerId}
              onlineUserIds={onlineUserIds}
              disabled={busy}
              onSelectSeat={(seatIndex) =>
                runAction(() =>
                  roomApi.selectSeat({
                    roomId,
                    seatIndex,
                    targetPlayerId: selectedBotId ?? undefined,
                    expectedVersion: version,
                  })
                )
              }
            />
          </section>
        </div>
      </div>
    </div>
  );
}
