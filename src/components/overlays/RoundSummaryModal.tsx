"use client";

import Link from "next/link";
import { getTeamTheme } from "@/lib/ui/team-colors";
import type { PublicGameView } from "@/server/realtime-broadcaster";

interface RoundSummaryModalProps {
  readonly publicState: PublicGameView;
}

export function RoundSummaryModal({ publicState }: RoundSummaryModalProps) {
  const sortedTeams = [...publicState.teams].sort(
    (a, b) => b.cumulativeScore - a.cumulativeScore
  );
  const winnerIds = new Set(publicState.winnerTeamIds);
  const isTie = winnerIds.size > 1;

  return (
    <div className="felt-surface flex min-h-[100dvh] items-center justify-center p-4">
      <div className="casino-panel w-full max-w-xl rounded-2xl p-6">
        <p className="text-center text-xs font-semibold uppercase tracking-widest text-amber-300">
          All 13 Rounds Complete
        </p>
        <h2 className="mt-1 text-center text-3xl font-bold text-white">
          {isTie ? "Shared Victory!" : "Final Standings"}
        </h2>

        <div className="mt-5 space-y-2.5">
          {sortedTeams.map((team, rank) => {
            const isWinner = winnerIds.has(team.id);
            const theme = getTeamTheme(team.teamIndex);
            const members = publicState.players
              .filter((p) => p.teamId === team.id)
              .map((p) => p.name)
              .join(", ");

            return (
              <div
                key={team.id}
                className={`flex items-center justify-between rounded-xl border px-4 py-3 ${
                  isWinner
                    ? "border-amber-400 bg-amber-500/20 ring-1 ring-amber-400/50"
                    : "border-white/10 bg-black/35"
                }`}
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-bold text-amber-300">
                      #{rank + 1}
                    </span>
                    <span className={`font-bold ${theme.badgeText}`}>
                      {team.name}
                    </span>
                    {isWinner && (
                      <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-slate-950">
                        WINNER
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-300">{members}</p>
                </div>

                <div className="text-right">
                  <span className="block text-[10px] uppercase text-slate-400">
                    Cumulative
                  </span>
                  <span className="font-mono text-xl font-bold text-amber-300">
                    {team.cumulativeScore}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-6 flex justify-center">
          <Link
            href="/"
            className="rounded-xl bg-amber-500 px-6 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-amber-400"
          >
            Back to Home
          </Link>
        </div>
      </div>
    </div>
  );
}
