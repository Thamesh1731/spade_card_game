"use client";

import { getTeamTheme } from "@/lib/ui/team-colors";
import type { PublicGameView } from "@/server/realtime-broadcaster";

interface ScoreboardPanelProps {
  readonly publicState: PublicGameView;
  readonly compact?: boolean;
}

export function ScoreboardPanel({
  publicState,
  compact = false,
}: ScoreboardPanelProps) {
  const round = publicState.currentRound;
  const playerMap = new Map(publicState.players.map((p) => [p.id, p]));

  return (
    <div
      className={`casino-panel rounded-2xl ${
        compact ? "p-2.5 text-xs" : "p-3.5 text-xs sm:text-sm"
      }`}
    >
      <div className="mb-2 flex items-center justify-between">
        <h3 className="font-bold uppercase tracking-wider text-amber-300">
          Scoreboard
        </h3>
        <span className="text-[11px] text-slate-300">
          Round {publicState.currentRoundNumber || 1}/13
        </span>
      </div>

      <div className="space-y-1.5">
        {publicState.teams.map((team) => {
          const theme = getTeamTheme(team.teamIndex);
          const leader = team.leaderPlayerId
            ? playerMap.get(team.leaderPlayerId)
            : null;
          const bid = round?.bids[team.id]?.bidAmount;
          const tricksWon = round?.teamTricksWon[team.id] ?? 0;

          return (
            <div
              key={team.id}
              className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-black/35 px-2.5 py-1.5"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${theme.dot}`} />
                  <span className="truncate font-semibold text-white">
                    {team.name}
                  </span>
                </div>
                {!compact && leader && (
                  <p className="truncate text-[10px] text-slate-400">
                    Leader: {leader.name}
                  </p>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-3 text-right">
                <div>
                  <span className="block text-[10px] text-slate-400">
                    Bid/Won
                  </span>
                  <span className="font-mono font-semibold text-slate-200">
                    {bid !== null && bid !== undefined ? bid : "—"}/{tricksWon}
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] text-slate-400">Total</span>
                  <span className="font-mono font-bold text-amber-300">
                    {team.cumulativeScore}
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
