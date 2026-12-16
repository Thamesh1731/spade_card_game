"use client";

export function DealerSelectionOverlay() {
  return (
    <div className="felt-surface flex min-h-[100dvh] items-center justify-center p-4">
      <div className="casino-panel w-full max-w-md rounded-2xl p-6 text-center">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full border border-amber-400/50 bg-amber-500/15 text-xl text-amber-300">
          ♠
        </div>
        <h2 className="text-xl font-bold text-white">
          Selecting Initial Dealer...
        </h2>
        <p className="mt-2 text-sm text-slate-300">
          Drawing cards from a standard 52-card deck (J, Q, K invalid; Ace
          highest). Round 1 will begin momentarily.
        </p>
      </div>
    </div>
  );
}
