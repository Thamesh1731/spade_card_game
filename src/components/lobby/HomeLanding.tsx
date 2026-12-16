"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { User } from "@supabase/supabase-js";
import { ApiClientError, roomApi } from "@/lib/api/room-client";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import { AuthPanel } from "./AuthPanel";

export function HomeLanding() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [teamCount, setTeamCount] = useState(2);
  const [joinCode, setJoinCode] = useState("");
  const [loadingAction, setLoadingAction] = useState<"create" | "join" | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    try {
      const supabase = createBrowserSupabaseClient();
      void supabase.auth.getUser().then(({ data }) => setUser(data.user));
      const {
        data: { subscription },
      } = supabase.auth.onAuthStateChange((_event, session) => {
        setUser(session?.user ?? null);
      });
      return () => subscription.unsubscribe();
    } catch {
      return undefined;
    }
  }, []);

  const handleCreateRoom = async () => {
    setError(null);
    setLoadingAction("create");
    try {
      const res = await roomApi.createRoom({ teamCount });
      router.push(`/room/${res.roomId}`);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to create room."
      );
    } finally {
      setLoadingAction(null);
    }
  };

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleaned = joinCode.trim().toUpperCase();
    if (cleaned.length !== 6) {
      setError("Please enter a valid 6-character room code.");
      return;
    }
    setLoadingAction("join");
    try {
      const res = await roomApi.joinRoom({ code: cleaned });
      router.push(`/room/${res.roomId}`);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to join room."
      );
    } finally {
      setLoadingAction(null);
    }
  };

  return (
    <main className="felt-surface min-h-[100dvh] px-4 py-8 sm:px-6 lg:py-12">
      <div className="mx-auto max-w-5xl space-y-8">
        {/* Hero */}
        <header className="text-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-amber-400/35 bg-black/40 px-4 py-1 text-xs font-medium uppercase tracking-widest text-amber-300">
            <span>♠</span> Online Team Trick-Taking
          </div>
          <h1 className="mt-4 text-4xl font-bold tracking-tight text-white sm:text-5xl">
            Spade <span className="text-amber-400">Royale</span>
          </h1>
          <p className="mx-auto mt-3 max-w-2xl text-sm text-emerald-100/85 sm:text-base">
            A 13-round multiplayer team card game. Elect team leaders, bid
            collectively, follow suit with Spades always trump, and outscore
            opposing teams around a live green-felt table.
          </p>
        </header>

        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left: Auth & Room Actions */}
          <div className="space-y-5 lg:col-span-7">
            <AuthPanel user={user} onAuthChange={setUser} />

            {error && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-950/75 px-4 py-3 text-sm text-rose-200">
                {error}
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              {/* Create Room */}
              <div className="casino-panel flex flex-col justify-between rounded-2xl p-5">
                <div>
                  <h2 className="text-lg font-semibold text-amber-300">
                    Create Room
                  </h2>
                  <p className="mt-1 text-xs text-slate-300">
                    Host a new table for 2 to 5 equal teams.
                  </p>
                  <label className="mt-4 block text-xs font-medium text-slate-300">
                    Number of Teams
                  </label>
                  <div className="mt-1.5 flex gap-1.5">
                    {[2, 3, 4, 5].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setTeamCount(n)}
                        className={`flex-1 rounded-lg border py-2 text-sm font-semibold transition ${
                          teamCount === n
                            ? "border-amber-400 bg-amber-500 text-slate-950"
                            : "border-white/15 bg-black/30 text-slate-200 hover:bg-white/10"
                        }`}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={!user || loadingAction !== null}
                  onClick={handleCreateRoom}
                  className="mt-5 w-full rounded-xl bg-amber-500 py-3 text-sm font-bold text-slate-950 transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {loadingAction === "create" ? "Creating..." : "Create Room"}
                </button>
              </div>

              {/* Join Room */}
              <form
                onSubmit={handleJoinRoom}
                className="casino-panel flex flex-col justify-between rounded-2xl p-5"
              >
                <div>
                  <h2 className="text-lg font-semibold text-amber-300">
                    Join Room
                  </h2>
                  <p className="mt-1 text-xs text-slate-300">
                    Enter the 6-character room code from your host.
                  </p>
                  <label className="mt-4 block text-xs font-medium text-slate-300">
                    Room Code
                  </label>
                  <input
                    type="text"
                    maxLength={6}
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    placeholder="ABC123"
                    className="mt-1.5 w-full rounded-lg border border-white/15 bg-black/40 px-3 py-2.5 text-center font-mono text-lg font-bold tracking-[0.25em] text-amber-300 uppercase placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={!user || loadingAction !== null}
                  className="mt-5 w-full rounded-xl border border-amber-400/60 bg-amber-500/15 py-3 text-sm font-bold text-amber-200 transition hover:bg-amber-500/25 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {loadingAction === "join" ? "Joining..." : "Join Room"}
                </button>
              </form>
            </div>
          </div>

          {/* Right: Quick Rules Card */}
          <aside className="casino-panel rounded-2xl p-5 lg:col-span-5">
            <h2 className="text-base font-semibold text-amber-300">
              Distinctive Table Rules
            </h2>
            <ul className="mt-3 space-y-2.5 text-xs leading-relaxed text-slate-200/90 sm:text-sm">
              <li>
                <strong className="text-amber-300">1. Alternating Seats:</strong>{" "}
                Choose your seat in the lobby—every player&apos;s left and right
                neighbours must belong to opposing teams.
              </li>
              <li>
                <strong className="text-amber-300">2. Team Leader Bids:</strong>{" "}
                Each team elects a permanent leader who declares one collective
                bid per round.
              </li>
              <li>
                <strong className="text-amber-300">3. Spades Always Trump:</strong>{" "}
                Even a 2♠ beats an A♥, but you must follow the leading suit if
                you hold it.
              </li>
              <li>
                <strong className="text-amber-300">4. Clockwise Lead:</strong>{" "}
                The next trick&apos;s starting player rotates clockwise—never
                determined by the trick winner.
              </li>
              <li>
                <strong className="text-amber-300">5. 13 Escalating Rounds:</strong>{" "}
                Round 1 deals 1 card up to 13 cards in Round 13, adding decks
                dynamically as needed.
              </li>
            </ul>
          </aside>
        </div>
      </div>
    </main>
  );
}
