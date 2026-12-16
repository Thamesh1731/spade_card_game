-- Migration 5: Permanent AI Bots & Temporary Disconnection Takeover

-- 1. Extend room_players to support permanent bots (user_id NULL) and temporary takeover
ALTER TABLE public.room_players
  ALTER COLUMN user_id DROP NOT NULL;

ALTER TABLE public.room_players
  ADD COLUMN IF NOT EXISTS is_bot boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS bot_name text NULL,
  ADD COLUMN IF NOT EXISTS bot_difficulty text NULL CHECK (bot_difficulty IN ('easy', 'normal', 'hard')),
  ADD COLUMN IF NOT EXISTS bot_takeover_active boolean NOT NULL DEFAULT false;

ALTER TABLE public.room_players
  ADD CONSTRAINT room_players_identity_check CHECK (
    (is_bot = true AND user_id IS NULL AND bot_name IS NOT NULL AND bot_difficulty IS NOT NULL)
    OR
    (is_bot = false AND user_id IS NOT NULL)
  );

-- 2. Allow player_hands.user_id to be NULL for permanent bots
-- (RLS policy auth.uid() = user_id naturally blocks all human clients from reading bot hands)
ALTER TABLE public.player_hands
  ALTER COLUMN user_id DROP NOT NULL;

-- 3. Allow action_idempotency.user_id to be NULL for server-triggered bot actions
ALTER TABLE public.action_idempotency
  ALTER COLUMN user_id DROP NOT NULL;

-- 4. Index for finding disconnected humans eligible for temporary takeover
CREATE INDEX IF NOT EXISTS idx_room_players_bots
  ON public.room_players(room_id, is_bot, bot_takeover_active);
