-- Migration 1: Initial Schema for Multiplayer Team Card Game
-- Covers all 15 tables, constraints, indexes, and auth profile trigger.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Profiles (extends auth.users)
CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text NOT NULL CHECK (char_length(trim(display_name)) BETWEEN 1 AND 50),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Automatically create profile on Supabase Auth signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, display_name)
  VALUES (
    NEW.id,
    COALESCE(NULLIF(trim(NEW.raw_user_meta_data ->> 'display_name'), ''), 'Player-' || left(NEW.id::text, 6))
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 2. Rooms
CREATE TABLE public.rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL CHECK (char_length(code) = 6),
  host_user_id uuid NOT NULL REFERENCES public.profiles(id),
  status text NOT NULL DEFAULT 'lobby' CHECK (status IN ('lobby', 'in_progress', 'completed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Teams
CREATE TABLE public.teams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 40),
  team_index int NOT NULL CHECK (team_index BETWEEN 0 AND 4),
  leader_player_id uuid NULL,
  cumulative_score int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (room_id, team_index)
);

-- 4. Room Players (with UNIQUE(room_id, seat_index) for occupied seats)
CREATE TABLE public.room_players (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id),
  team_id uuid NULL REFERENCES public.teams(id) ON DELETE SET NULL,
  seat_index int NULL CHECK (seat_index >= 0),
  is_connected boolean NOT NULL DEFAULT true,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (room_id, user_id),
  UNIQUE (room_id, seat_index)
);

ALTER TABLE public.teams
  ADD CONSTRAINT teams_leader_player_fk
  FOREIGN KEY (leader_player_id)
  REFERENCES public.room_players(id)
  ON DELETE SET NULL;

-- 5. Leader Votes
CREATE TABLE public.leader_votes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  voter_player_id uuid NOT NULL REFERENCES public.room_players(id) ON DELETE CASCADE,
  candidate_player_id uuid NOT NULL REFERENCES public.room_players(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (team_id, voter_player_id)
);

-- 6. Games (with EngineConfig JSONB and optimistic concurrency version)
CREATE TABLE public.games (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid UNIQUE NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  phase text NOT NULL DEFAULT 'team_setup'
    CHECK (phase IN ('team_setup', 'leader_election', 'dealer_selection', 'bidding', 'playing', 'completed')),
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  seating_locked boolean NOT NULL DEFAULT false,
  current_round int NOT NULL DEFAULT 0 CHECK (current_round BETWEEN 0 AND 13),
  dealer_seat_index int NULL,
  starting_seat_index int NULL,
  current_turn_seat_index int NULL,
  winner_team_ids uuid[] NOT NULL DEFAULT '{}',
  version bigint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 7. Dealer Draws
CREATE TABLE public.dealer_draws (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  game_id uuid NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
  draw_iteration int NOT NULL CHECK (draw_iteration >= 1),
  player_id uuid NOT NULL REFERENCES public.room_players(id) ON DELETE CASCADE,
  suit text NOT NULL CHECK (suit IN ('spades', 'hearts', 'diamonds', 'clubs')),
  rank text NOT NULL,
  is_valid boolean NOT NULL,
  rank_value int NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 8. Rounds
CREATE TABLE public.rounds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  game_id uuid NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
  round_number int NOT NULL CHECK (round_number BETWEEN 1 AND 13),
  deck_count int NOT NULL CHECK (deck_count >= 1),
  dealer_seat_index int NOT NULL CHECK (dealer_seat_index >= 0),
  starting_seat_index int NOT NULL CHECK (starting_seat_index >= 0),
  bidding_team_order uuid[] NOT NULL,
  current_bidding_team_index int NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'bidding' CHECK (status IN ('bidding', 'playing', 'completed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (game_id, round_number)
);

-- 9. Round Cards (server-only deck pool; never exposed to clients)
CREATE TABLE public.round_cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  round_id uuid NOT NULL REFERENCES public.rounds(id) ON DELETE CASCADE,
  round_card_id text NOT NULL,
  deck_number int NOT NULL CHECK (deck_number >= 1),
  suit text NOT NULL CHECK (suit IN ('spades', 'hearts', 'diamonds', 'clubs')),
  rank text NOT NULL,
  deal_order int NOT NULL,
  owner_player_id uuid NULL REFERENCES public.room_players(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'in_deck' CHECK (status IN ('in_deck', 'in_hand', 'played')),
  UNIQUE (round_id, round_card_id)
);

-- 10. Player Hands (RLS-isolated per owner user_id)
CREATE TABLE public.player_hands (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  round_id uuid NOT NULL REFERENCES public.rounds(id) ON DELETE CASCADE,
  player_id uuid NOT NULL REFERENCES public.room_players(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  round_card_id text NOT NULL,
  deck_number int NOT NULL CHECK (deck_number >= 1),
  suit text NOT NULL CHECK (suit IN ('spades', 'hearts', 'diamonds', 'clubs')),
  rank text NOT NULL,
  is_played boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (round_id, round_card_id)
);

-- 11. Team Bids
CREATE TABLE public.team_bids (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  round_id uuid NOT NULL REFERENCES public.rounds(id) ON DELETE CASCADE,
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  bid_order_index int NOT NULL CHECK (bid_order_index >= 0),
  bid_amount int NULL CHECK (bid_amount >= 0),
  submitted_by_player_id uuid NULL REFERENCES public.room_players(id) ON DELETE SET NULL,
  submitted_at timestamptz NULL,
  UNIQUE (round_id, team_id)
);

-- 12. Tricks
CREATE TABLE public.tricks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  round_id uuid NOT NULL REFERENCES public.rounds(id) ON DELETE CASCADE,
  trick_number int NOT NULL CHECK (trick_number >= 1),
  starting_seat_index int NOT NULL CHECK (starting_seat_index >= 0),
  current_turn_seat_index int NOT NULL CHECK (current_turn_seat_index >= 0),
  leading_suit text NULL CHECK (leading_suit IN ('spades', 'hearts', 'diamonds', 'clubs')),
  winner_player_id uuid NULL REFERENCES public.room_players(id) ON DELETE SET NULL,
  winner_team_id uuid NULL REFERENCES public.teams(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (round_id, trick_number)
);

-- 13. Trick Plays
CREATE TABLE public.trick_plays (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trick_id uuid NOT NULL REFERENCES public.tricks(id) ON DELETE CASCADE,
  play_order int NOT NULL CHECK (play_order >= 0),
  player_id uuid NOT NULL REFERENCES public.room_players(id) ON DELETE CASCADE,
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  seat_index int NOT NULL CHECK (seat_index >= 0),
  round_card_id text NOT NULL,
  deck_number int NOT NULL CHECK (deck_number >= 1),
  suit text NOT NULL CHECK (suit IN ('spades', 'hearts', 'diamonds', 'clubs')),
  rank text NOT NULL,
  played_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (trick_id, player_id),
  UNIQUE (trick_id, play_order)
);

-- 14. Round Team Scores
CREATE TABLE public.round_team_scores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  round_id uuid NOT NULL REFERENCES public.rounds(id) ON DELETE CASCADE,
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  bid_amount int NOT NULL CHECK (bid_amount >= 0),
  tricks_won int NOT NULL CHECK (tricks_won >= 0),
  round_score int NOT NULL,
  cumulative_score_after int NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (round_id, team_id)
);

-- 15. Action Idempotency
CREATE TABLE public.action_idempotency (
  idempotency_key uuid PRIMARY KEY,
  game_id uuid NOT NULL REFERENCES public.games(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  action_type text NOT NULL,
  response_payload jsonb NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Indexes
CREATE INDEX idx_rooms_code ON public.rooms(code);
CREATE INDEX idx_room_players_room_seat ON public.room_players(room_id, seat_index);
CREATE INDEX idx_room_players_user ON public.room_players(user_id);
CREATE INDEX idx_teams_room ON public.teams(room_id);
CREATE INDEX idx_leader_votes_room_team ON public.leader_votes(room_id, team_id);
CREATE INDEX idx_dealer_draws_game ON public.dealer_draws(game_id, draw_iteration);
CREATE INDEX idx_rounds_game_number ON public.rounds(game_id, round_number);
CREATE INDEX idx_round_cards_round ON public.round_cards(round_id, status);
CREATE INDEX idx_player_hands_owner_active ON public.player_hands(round_id, user_id) WHERE is_played = false;
CREATE INDEX idx_team_bids_round ON public.team_bids(round_id);
CREATE INDEX idx_tricks_round_number ON public.tricks(round_id, trick_number);
CREATE INDEX idx_trick_plays_trick_order ON public.trick_plays(trick_id, play_order);
CREATE INDEX idx_round_team_scores_team ON public.round_team_scores(team_id, round_id);
CREATE INDEX idx_action_idempotency_game ON public.action_idempotency(game_id, created_at);
