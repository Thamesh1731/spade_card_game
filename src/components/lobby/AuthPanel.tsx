"use client";

import { useState } from "react";
import type { User } from "@supabase/supabase-js";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";

interface AuthPanelProps {
  readonly user: User | null;
  readonly onAuthChange: (user: User | null) => void;
}

export function AuthPanel({ user, onAuthChange }: AuthPanelProps) {
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState<"guest" | "signin" | "signup">("guest");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleGuestSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const supabase = createBrowserSupabaseClient();
      const { data, error: authErr } = await supabase.auth.signInAnonymously({
        options: {
          data: {
            display_name: displayName.trim() || "Guest Player",
          },
        },
      });
      if (authErr) throw authErr;
      onAuthChange(data.user);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Authentication failed. Check Supabase configuration."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const supabase = createBrowserSupabaseClient();
      if (mode === "signup") {
        const { data, error: signUpErr } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: { display_name: displayName.trim() || email.split("@")[0] },
          },
        });
        if (signUpErr) throw signUpErr;
        if (!data.session) {
          setError(
            "Account created! Please check your email inbox to confirm your address before signing in."
          );
          return;
        }
        onAuthChange(data.user);
      } else {
        const { data, error: signInErr } = await supabase.auth.signInWithPassword(
          { email, password }
        );
        if (signInErr) throw signInErr;
        onAuthChange(data.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setLoading(false);
    }
  };

  const handleSignOut = async () => {
    setLoading(true);
    try {
      const supabase = createBrowserSupabaseClient();
      await supabase.auth.signOut();
      onAuthChange(null);
    } finally {
      setLoading(false);
    }
  };

  if (user) {
    const name =
      (user.user_metadata?.display_name as string | undefined) ??
      user.email ??
      `Player-${user.id.slice(0, 6)}`;
    return (
      <div className="casino-panel flex items-center justify-between gap-4 rounded-xl px-4 py-3">
        <div>
          <p className="text-xs uppercase tracking-wider text-amber-300/80">
            Signed In
          </p>
          <p className="font-semibold text-white">{name}</p>
        </div>
        <button
          type="button"
          onClick={handleSignOut}
          disabled={loading}
          className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-sm text-slate-200 transition hover:bg-white/10"
        >
          Sign Out
        </button>
      </div>
    );
  }

  return (
    <div className="casino-panel rounded-2xl p-5">
      <div className="mb-4 flex gap-2 border-b border-white/10 pb-3 text-sm">
        {(
          [
            ["guest", "Quick Guest"],
            ["signin", "Sign In"],
            ["signup", "Create Account"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => {
              setMode(key);
              setError(null);
            }}
            className={`rounded-lg px-3 py-1.5 font-medium transition ${
              mode === key
                ? "bg-amber-500 text-slate-950"
                : "text-slate-300 hover:bg-white/10"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {error && (
        <p className="mb-3 rounded-lg border border-rose-500/40 bg-rose-950/60 px-3 py-2 text-sm text-rose-200">
          {error}
        </p>
      )}

      {mode === "guest" ? (
        <form onSubmit={handleGuestSignIn} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              Display Name
            </label>
            <input
              type="text"
              required
              maxLength={40}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Enter your table name"
              className="w-full rounded-lg border border-white/15 bg-black/35 px-3 py-2.5 text-sm text-white placeholder:text-slate-400 focus:border-amber-400 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-amber-500 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-amber-400 disabled:opacity-50"
          >
            {loading ? "Entering..." : "Continue as Guest"}
          </button>
        </form>
      ) : (
        <form onSubmit={handleEmailAuth} className="space-y-3">
          {mode === "signup" && (
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-300">
                Display Name
              </label>
              <input
                type="text"
                required
                maxLength={40}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Your table name"
                className="w-full rounded-lg border border-white/15 bg-black/35 px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
              />
            </div>
          )}
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              Email
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-lg border border-white/15 bg-black/35 px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-300">
              Password
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-lg border border-white/15 bg-black/35 px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-amber-500 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-amber-400 disabled:opacity-50"
          >
            {loading
              ? "Please wait..."
              : mode === "signup"
                ? "Create Account"
                : "Sign In"}
          </button>
        </form>
      )}
    </div>
  );
}
