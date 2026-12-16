export interface TeamVisualTheme {
  readonly badgeBg: string;
  readonly badgeText: string;
  readonly border: string;
  readonly dot: string;
}

const TEAM_THEMES: readonly TeamVisualTheme[] = [
  {
    badgeBg: "bg-amber-500/20",
    badgeText: "text-amber-300",
    border: "border-amber-400/50",
    dot: "bg-amber-400",
  },
  {
    badgeBg: "bg-sky-500/20",
    badgeText: "text-sky-300",
    border: "border-sky-400/50",
    dot: "bg-sky-400",
  },
  {
    badgeBg: "bg-rose-500/20",
    badgeText: "text-rose-300",
    border: "border-rose-400/50",
    dot: "bg-rose-400",
  },
  {
    badgeBg: "bg-violet-500/20",
    badgeText: "text-violet-300",
    border: "border-violet-400/50",
    dot: "bg-violet-400",
  },
  {
    badgeBg: "bg-teal-500/20",
    badgeText: "text-teal-300",
    border: "border-teal-400/50",
    dot: "bg-teal-400",
  },
];

export function getTeamTheme(teamIndex: number): TeamVisualTheme {
  return TEAM_THEMES[teamIndex % TEAM_THEMES.length] ?? TEAM_THEMES[0]!;
}
