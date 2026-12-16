-- Migration 4: Supabase Realtime Publication
-- Enables Postgres Changes on public game tables and RLS-protected player_hands.
-- Intentionally EXCLUDES round_cards and action_idempotency so deck order never streams.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE
      public.rooms,
      public.room_players,
      public.teams,
      public.leader_votes,
      public.games,
      public.dealer_draws,
      public.rounds,
      public.player_hands,
      public.team_bids,
      public.tricks,
      public.trick_plays,
      public.round_team_scores;
  END IF;
END
$$;
