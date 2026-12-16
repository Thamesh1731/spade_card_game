"use client";

import type { Player, Team } from "@/engine";
import { getTeamTheme } from "@/lib/ui/team-colors";

interface CircularSeatPickerProps {
  readonly seats: readonly (string | null)[];
  readonly players: readonly Player[];
  readonly teams: readonly Team[];
  readonly myPlayerId: string;
  readonly onlineUserIds: readonly string[];
  readonly onSelectSeat: (seatIndex: number) => void;
  readonly disabled?: boolean;
}

export function CircularSeatPicker({
  seats,
  players,
  teams,
  myPlayerId,
  onSelectSeat,
  disabled = false,
}: CircularSeatPickerProps) {
  const playerMap = new Map(players.map((p) => [p.id, p]));
  const teamMap = new Map(teams.map((t) => [t.id, t]));
  const n = Math.max(seats.length, 2);

  return (
    <div className="relative mx-auto aspect-square w-full max-w-[360px] sm:max-w-[420px]">
      {/* Felt Circle */}
      <div className="felt-surface absolute inset-8 rounded-full border-4 border-amber-500/45 shadow-[0_0_50px_rgba(0,0,0,0.65)] flex items-center justify-center">
        <div className="px-4 text-center">
          <p className="text-xs font-semibold uppercase tracking-widest text-amber-300/85">
            Clockwise Table
          </p>
          <p className="mt-1 text-[11px] text-emerald-100/75">
            Tap any open seat to sit. Neighbours must be opposing teams.
          </p>
        </div>
      </div>

      {/* Circular Seats */}
      {seats.map((occupantId, idx) => {
        const angle = (idx / n) * 2 * Math.PI - Math.PI / 2;
        const radiusPct = 42;
        const leftPct = 50 + radiusPct * Math.cos(angle);
        const topPct = 50 + radiusPct * Math.sin(angle);

        const occupant = occupantId ? playerMap.get(occupantId) : undefined;
        const team = occupant?.teamId ? teamMap.get(occupant.teamId) : undefined;
        const theme = team ? getTeamTheme(team.teamIndex) : null;
        const isMe = occupantId === myPlayerId;
        const isOpen = occupantId === null;

        return (
          <button
            key={idx}
            type="button"
            disabled={disabled || (!isOpen && !isMe)}
            onClick={() => isOpen && onSelectSeat(idx)}
            style={{
              left: `${leftPct}%`,
              top: `${topPct}%`,
              transform: "translate(-50%, -50%)",
            }}
            className={`absolute flex min-w-[78px] flex-col items-center rounded-xl border px-2.5 py-1.5 text-center shadow-lg transition sm:min-w-[92px] ${
              isMe
                ? "border-amber-400 bg-amber-950/90 ring-2 ring-amber-400/50"
                : isOpen
                  ? "border-dashed border-emerald-300/50 bg-black/65 hover:border-amber-400 hover:bg-emerald-950/80"
                  : "border-white/20 bg-slate-950/90"
            }`}
          >
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Seat {idx + 1}
            </span>
            {occupant ? (
              <>
                <div className="flex max-w-[88px] items-center gap-1">
                  <span className="truncate text-xs font-semibold text-white">
                    {occupant.name}
                  </span>
                  {occupant.isBot && (
                    <span className="shrink-0 rounded bg-sky-500/25 px-1 text-[9px] font-bold text-sky-300">
                      AI
                    </span>
                  )}
                </div>
                {team && theme ? (
                  <span
                    className={`mt-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${theme.badgeBg} ${theme.badgeText}`}
                  >
                    {team.name}
                  </span>
                ) : (
                  <span className="mt-0.5 text-[10px] text-amber-300/70">
                    No team
                  </span>
                )}
              </>
            ) : (
              <span className="mt-0.5 text-xs font-medium text-emerald-300">
                Open
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
