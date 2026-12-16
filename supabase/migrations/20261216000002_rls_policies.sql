-- Migration 2: Row Level Security (RLS) Policies
-- Private hands are strictly isolated to auth.uid() = user_id.
-- round_cards and action_idempotency are completely inaccessible to clients.
-- All game mutations occur exclusively via server-side service_role.

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_players ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leader_votes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.games ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dealer_draws ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rounds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.round_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.player_hands ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_bids ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tricks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trick_plays ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.round_team_scores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.action_idempotency ENABLE ROW LEVEL SECURITY;

-- Helper: verifies the authenticated user belongs to the specified room
CREATE OR REPLACE FUNCTION public.is_room_member(p_room_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.room_players rp
    WHERE rp.room_id = p_room_id
      AND rp.user_id = auth.uid()
  );
$$;

-- Helper: resolves room_id from a game_id
CREATE OR REPLACE FUNCTION public.is_game_member(p_game_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.games g
    JOIN public.room_players rp ON rp.room_id = g.room_id
    WHERE g.id = p_game_id
      AND rp.user_id = auth.uid()
  );
$$;

-- Helper: resolves room_id from a round_id
CREATE OR REPLACE FUNCTION public.is_round_member(p_round_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.rounds r
    JOIN public.games g ON g.id = r.game_id
    JOIN public.room_players rp ON rp.room_id = g.room_id
    WHERE r.id = p_round_id
      AND rp.user_id = auth.uid()
  );
$$;

-- 1. Profiles
CREATE POLICY "profiles_select_authenticated"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "profiles_update_own"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- 2. Rooms & Room Players & Teams
CREATE POLICY "rooms_select_member"
  ON public.rooms FOR SELECT
  TO authenticated
  USING (public.is_room_member(id));

CREATE POLICY "room_players_select_member"
  ON public.room_players FOR SELECT
  TO authenticated
  USING (public.is_room_member(room_id));

CREATE POLICY "teams_select_member"
  ON public.teams FOR SELECT
  TO authenticated
  USING (public.is_room_member(room_id));

CREATE POLICY "leader_votes_select_member"
  ON public.leader_votes FOR SELECT
  TO authenticated
  USING (public.is_room_member(room_id));

-- 3. Games, Dealer Draws, Rounds
CREATE POLICY "games_select_member"
  ON public.games FOR SELECT
  TO authenticated
  USING (public.is_room_member(room_id));

CREATE POLICY "dealer_draws_select_member"
  ON public.dealer_draws FOR SELECT
  TO authenticated
  USING (public.is_game_member(game_id));

CREATE POLICY "rounds_select_member"
  ON public.rounds FOR SELECT
  TO authenticated
  USING (public.is_game_member(game_id));

-- 4. Private Player Hands (STRICTLY owner-only SELECT)
CREATE POLICY "player_hands_select_owner_only"
  ON public.player_hands FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- 5. Bids, Tricks, Trick Plays, Scores (visible to room members)
CREATE POLICY "team_bids_select_member"
  ON public.team_bids FOR SELECT
  TO authenticated
  USING (public.is_round_member(round_id));

CREATE POLICY "tricks_select_member"
  ON public.tricks FOR SELECT
  TO authenticated
  USING (public.is_round_member(round_id));

CREATE POLICY "trick_plays_select_member"
  ON public.trick_plays FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.tricks t
      WHERE t.id = trick_plays.trick_id
        AND public.is_round_member(t.round_id)
    )
  );

CREATE POLICY "round_team_scores_select_member"
  ON public.round_team_scores FOR SELECT
  TO authenticated
  USING (public.is_round_member(round_id));

-- Note: round_cards and action_idempotency intentionally have NO client SELECT policies.
-- All INSERT/UPDATE/DELETE operations are denied to anon/authenticated and executed via service_role.
