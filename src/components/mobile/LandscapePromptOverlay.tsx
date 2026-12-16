"use client";

interface LandscapePromptOverlayProps {
  readonly visible: boolean;
  readonly fallbackHint: string | null;
  readonly onEnterFullscreen: () => void;
  readonly onContinueAnyway: () => void;
}

export function LandscapePromptOverlay({
  visible,
  fallbackHint,
  onEnterFullscreen,
  onContinueAnyway,
}: LandscapePromptOverlayProps) {
  if (!visible) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Rotate device to landscape"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-5 backdrop-blur-md"
    >
      <div className="casino-panel w-full max-w-sm rounded-2xl p-6 text-center">
        {/* Rotate-device SVG illustration */}
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl border border-amber-400/40 bg-amber-500/10 text-amber-300">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            className="h-9 w-9"
            aria-hidden="true"
          >
            <rect x="6" y="3" width="12" height="18" rx="2" />
            <path d="M12 18h.01" />
            <path d="M2 12a10 10 0 0 1 10-10" strokeDasharray="2 2" />
          </svg>
        </div>

        <p className="text-sm font-medium leading-relaxed text-white">
          For the best gaming experience, please switch your phone to landscape
          mode and enable full-screen mode.
        </p>

        {fallbackHint && (
          <p className="mt-3 rounded-lg border border-amber-400/35 bg-amber-950/60 px-3 py-2 text-xs text-amber-200">
            {fallbackHint}
          </p>
        )}

        <div className="mt-5 space-y-2.5">
          <button
            type="button"
            onClick={onEnterFullscreen}
            className="w-full rounded-xl bg-amber-500 py-3 text-sm font-bold text-slate-950 transition hover:bg-amber-400"
          >
            Enter Full Screen
          </button>
          <button
            type="button"
            onClick={onContinueAnyway}
            className="w-full rounded-xl border border-white/20 bg-white/5 py-2.5 text-sm font-medium text-slate-200 transition hover:bg-white/10"
          >
            Continue Anyway
          </button>
        </div>
      </div>
    </div>
  );
}
