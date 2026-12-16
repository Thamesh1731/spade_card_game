-- Migration 6: Explicit Schema & Table Grants
-- Grants full schema/table/sequence/routine privileges to service_role,
-- and strictly scoped SELECT privileges to authenticated on the 13 client-readable tables.
-- Intentionally grants ZERO privileges to authenticated or anon on round_cards and action_idempotency.

GRANT USAGE ON SCHEMA public TO service_role, authenticated;

-- Service role (server-only authoritative operations)
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT ALL ON ALL ROUTINES IN SCHEMA public TO service_role;

-- Authenticated clients: SELECT only on the 13 RLS-protected tables
GRANT SELECT ON
  public.profiles,
  public.rooms,
  public.teams,
  public.room_players,
  public.leader_votes,
  public.games,
  public.dealer_draws,
  public.rounds,
  public.player_hands,
  public.team_bids,
  public.tricks,
  public.trick_plays,
  public.round_team_scores
TO authenticated;

-- Authenticated clients may only update their own profile display_name/updated_at (enforced by RLS)
GRANT UPDATE (display_name, updated_at) ON public.profiles TO authenticated;
