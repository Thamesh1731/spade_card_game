"use client";

import type { RealtimeConnectionStatus } from "@/lib/realtime/types";

interface ConnectionBannerProps {
  readonly status: RealtimeConnectionStatus;
  readonly onReconnect?: () => void;
}

export function ConnectionBanner({ status, onReconnect }: ConnectionBannerProps) {
  if (status === "connected") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-950/70 px-2.5 py-0.5 text-xs text-emerald-300">
        <span className="h-2 w-2 rounded-full bg-emerald-400" />
        Live
      </span>
    );
  }

  return (
    <div className="inline-flex items-center gap-2 rounded-full border border-amber-400/40 bg-amber-950/80 px-3 py-0.5 text-xs text-amber-200">
      <span className="h-2 w-2 animate-pulse rounded-full bg-amber-400" />
      <span>
        {status === "connecting"
          ? "Connecting..."
          : status === "reconnecting"
            ? "Reconnecting..."
            : "Disconnected"}
      </span>
      {onReconnect && (
        <button
          type="button"
          onClick={onReconnect}
          className="underline decoration-amber-300/70 hover:text-white"
        >
          Sync
        </button>
      )}
    </div>
  );
}
