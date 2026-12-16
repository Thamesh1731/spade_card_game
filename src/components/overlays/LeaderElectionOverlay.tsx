"use client";

import { useState } from "react";
import { ApiClientError, roomApi } from "@/lib/api/room-client";
import { getTeamTheme } from "@/lib/ui/team-colors";
import type { PublicGameView } from "@/server/realtime-broadcaster";

interface LeaderElectionOverlayProps {
  readonly roomId: string;
  readonly myPlayerId: string;
  readonly version: number;
  readonly publicState: PublicGameView;
}

export function LeaderElectionOverlay({
  roomId,
  myPlayerId,
  version,
  publicState,
}: LeaderElectionOverlayProps) {
  const [selectedCandidate, setSelectedCandidate] = useState<string | null>(
    null
  );
  const [voted, setVoted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const myPlayer = publicState.players.find((p) => p.id === myPlayerId);
  const myTeam = publicState.teams.find((t) => t.id === myPlayer?.teamId);
  const teammates = publicState.players.filter(
    (p) => p.teamId === myPlayer?.teamId
  );

  const handleVote = async () => {
    if (!selectedCandidate) return;
    setError(null);
    setBusy(true);
    try {
      await roomApi.voteLeader({
        roomId,
        candidatePlayerId: selectedCandidate,
        expectedVersion: version,
      });
      setVoted(true);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Vote failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="felt-surface flex min-h-[100dvh] items-center justify-center p-4">
      <div className="casino-panel w-full max-w-lg rounded-2xl p-6">
        <p className="text-xs font-semibold uppercase tracking-widest text-amber-300">
          Phase 1 · Team Leader Election
        </p>
        <h2 className="mt-1 text-2xl font-bold text-white">
          Elect Your Team Leader
        </h2>
        <p className="mt-1 text-sm text-slate-300">
          Your elected leader will declare{" "}
          <span className="font-semibold text-amber-300">
            {myTeam?.name ?? "your team"}
          </span>
          &apos;s collective bid for all 13 rounds.
        </p>

        {error && (
          <p className="mt-3 rounded-lg border border-rose-500/40 bg-rose-950/70 px-3 py-2 text-xs text-rose-200">
            {error}
          </p>
        )}

        <div className="mt-5 space-y-2">
          {teammates.map((member) => {
            const theme = myTeam ? getTeamTheme(myTeam.teamIndex) : null;
            const isSelected = selectedCandidate === member.id;
            return (
              <button
                key={member.id}
                type="button"
                disabled={voted || busy}
                onClick={() => setSelectedCandidate(member.id)}
                className={`flex w-full items-center justify-between rounded-xl border px-4 py-3 text-left transition ${
                  isSelected
                    ? "border-amber-400 bg-amber-500/20"
                    : "border-white/15 bg-black/30 hover:bg-white/10"
                }`}
              >
                <span className="font-medium text-white">
                  {member.name}
                  {member.id === myPlayerId && (
                    <span className="ml-1.5 text-xs text-amber-300">(You)</span>
                  )}
                </span>
                {theme && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs ${theme.badgeBg} ${theme.badgeText}`}
                  >
                    Seat {(member.seatIndex ?? 0) + 1}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          disabled={!selectedCandidate || voted || busy}
          onClick={handleVote}
          className="mt-5 w-full rounded-xl bg-amber-500 py-3 text-sm font-bold text-slate-950 transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-45"
        >
          {voted
            ? "Vote Submitted — Waiting for Other Players..."
            : busy
              ? "Submitting..."
              : "Submit Leader Vote"}
        </button>
      </div>
    </div>
  );
}
