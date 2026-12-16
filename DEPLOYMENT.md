# Deployment Guide — Spade Royale (Vercel + Supabase)

## 1. Prerequisites
- A **Supabase** project (PostgreSQL + Auth + Realtime).
- A **Vercel** account connected to this repository.
- Node.js 20+ (tested on Node 24).

## 2. Supabase Database & Auth Setup
1. In your Supabase Dashboard → **Authentication → Providers**, enable:
   - **Email** (for account sign-in/sign-up).
   - **Anonymous Sign-Ins** (for Quick Guest play).
2. Apply all 5 SQL migrations in `supabase/migrations/` in exact order using the Supabase CLI (`supabase db push`) or the SQL Editor:
   1. `20261216000001_initial_schema.sql`
   2. `20261216000002_rls_policies.sql`
   3. `20261216000003_atomic_rpcs.sql`
   4. `20261216000004_realtime_publication.sql`
   5. `20261216000005_ai_bots.sql`
3. Verify in **Database → Replication** that `supabase_realtime` includes the public game tables and `player_hands`, and **excludes** `round_cards` and `action_idempotency`.

## 3. Environment Variables

Configure these in **Vercel → Project Settings → Environment Variables** (for both **Production** and **Preview** environments, using separate Supabase projects for Preview vs Production):

| Variable | Scope | Secret? | Description |
|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Client & Server | No | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Client & Server | No | Supabase public anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | **Server Only** | **YES** | Supabase service-role key (never prefix with `NEXT_PUBLIC_`) |
| `CRON_SECRET` | **Server Only** | **YES** | Secret authorizing Vercel Cron requests to `/api/cron/bots` |

## 4. Vercel Deployment Steps
1. Import the repository into Vercel (Framework Preset: **Next.js**).
2. Build Command: `npm run build` (default).
3. Install Command: `npm install` (default).
4. Add all 4 environment variables above.
5. Deploy! Next.js Route Handlers under `/api/rooms/**` run server-side with `SUPABASE_SERVICE_ROLE_KEY`, while static card/felt assets in `public/assets/` are served via Vercel's CDN.

## 4.1 Vercel Cron Plan & Disconnect Takeover Timing
- `vercel.json` schedules `/api/cron/bots` at `* * * * *` (every 1 minute).
- **Plan requirement:** Per-minute Vercel Cron requires a **Vercel Pro (or Enterprise)** plan; Vercel Hobby plans only allow daily crons (`0 0 * * *`). Additionally, Vercel Cron triggers only on **Production** deployments—for **Preview/Staging** or Hobby deployments, trigger `GET /api/cron/bots` (with `Authorization: Bearer $CRON_SECRET`) from Supabase `pg_cron` or an external scheduler.
- **Actual disconnect takeover delay:** With `disconnectGracePeriodSeconds = 20` and a 1-minute cron interval, a disconnected human's seat enters temporary bot takeover in **20 to ~80 seconds** (20s grace period + up to 60s until the next cron tick) when no active client triggers `/api/rooms/[roomId]/bot-tick`.

## 5. Post-Deployment Verification Checklist
- [ ] Sign in as Guest / Email on `/` and create a room.
- [ ] Join the room from a second browser/device using the 6-character code.
- [ ] Verify circular seat selection blocks adjacent teammates.
- [ ] Complete leader election, dealer selection, Round 1 bidding, and card play.
- [ ] Refresh mid-trick on mobile & desktop to verify state + private hand recovery.
