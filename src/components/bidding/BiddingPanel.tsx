"use client";

import { useState } from "react";
import { ApiClientError, roomApi } from "@/lib/api/room-client";
import { getTeamTheme } from "@/lib/ui/team-colors";
import type { PublicGameView } from "@/server/realtime-broadcaster";

interface BiddingPanelProps {
  readonly roomId: string;
  readonly myPlayerId: string;
  readonly version: number;
  readonly publicState: PublicGameView;
}

export function BiddingPanel({
  roomId,
  myPlayerId,
  version,
  publicState,
}: BiddingPanelProps) {
  const round = publicState.currentRound;
  const [bidValue, setBidValue] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!round || publicState.phase !== "bidding") return null;

  const expectedTeamId =
    round.biddingTeamOrder[round.currentBiddingTeamIndex] ?? "";
  const expectedTeam = publicState.teams.find((t) => t.id === expectedTeamId);
  const isMyTurnToBid = expectedTeam?.leaderPlayerId === myPlayerId;

  const handleSubmit = async () => {
    if (!expectedTeam) return;
    setError(null);
    setBusy(true);
    try {
      await roomApi.submitBid({
        roomId,
        teamId: expectedTeam.id,
        bidAmount: bidValue,
        expectedVersion: version,
      });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Bid failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="casino-panel w-full max-w-md rounded-2xl p-3 sm:p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold uppercase tracking-wider text-amber-300">
          Round {round.roundNumber} Bidding (0–{round.roundNumber})
        </span>
        <span className="text-xs text-slate-300">
          Turn:{" "}
          <strong className="text-white">{expectedTeam?.name ?? "—"}</strong>
        </span>
      </div>

      {/* Team bids progress */}
      <div className="mt-2 flex flex-wrap gap-1.5">
        {round.biddingTeamOrder.map((tid) => {
          const team = publicState.teams.find((t) => t.id === tid);
          const bid = round.bids[tid]?.bidAmount;
          const theme = team ? getTeamTheme(team.teamIndex) : null;
          return (
            <div
              key={tid}
              className={`rounded-lg border px-2 py-1 text-[11px] ${
                tid === expectedTeamId
                  ? "border-amber-400 bg-amber-500/20 text-white"
                  : "border-white/10 bg-black/35 text-slate-300"
              }`}
            >
              <span className={theme?.badgeText}>{team?.name}:</span>{" "}
              <strong>{bid !== null && bid !== undefined ? bid : "…"}</strong>
            </div>
          );
        })}
      </div>

      {error && (
        <p className="mt-2 text-xs text-rose-300">{error}</p>
      )}

      {isMyTurnToBid ? (
        <div className="mt-3 space-y-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {Array.from({ length: round.roundNumber + 1 }, (_, n) => (
              <button
                key={n}
                type="button"
                disabled={busy}
                onClick={() => setBidValue(n)}
                className={`min-w-[34px] rounded-lg border px-2 py-1.5 text-xs font-bold transition ${
                  bidValue === n
                    ? "border-amber-400 bg-amber-500 text-slate-950"
                    : "border-white/15 bg-black/40 text-white hover:bg-white/10"
                }`}
              >
                {n}
              </button>
            ))}
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={handleSubmit}
            className="w-full rounded-xl bg-amber-500 py-2 text-xs font-bold text-slate-950 transition hover:bg-amber-400 disabled:opacity-50 sm:text-sm"
          >
            {busy
              ? "Submitting..."
              : `Declare ${expectedTeam?.name} Bid: ${bidValue}`}
          </button>
        </div>
      ) : (
        <p className="mt-2.5 text-xs text-slate-300">
          Waiting for {expectedTeam?.name}&apos;s elected leader to declare
          their collective bid...
        </p>
      )}
    </div>
  );
}
