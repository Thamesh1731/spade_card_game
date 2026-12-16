-- Migration 3: Atomic PostgreSQL Concurrency Helpers & RPCs
-- Uses FOR UPDATE row locking, optimistic version checks, and idempotency keys.

CREATE OR REPLACE FUNCTION public.rpc_select_seat(
  p_room_id uuid,
  p_user_id uuid,
  p_seat_index int,
  p_expected_version bigint,
  p_idempotency_key uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_game public.games%ROWTYPE;
  v_player public.room_players%ROWTYPE;
  v_existing_idem jsonb;
  v_result jsonb;
BEGIN
  -- Lock game row for update
  SELECT * INTO v_game
  FROM public.games
  WHERE room_id = p_room_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'GAME_NOT_FOUND';
  END IF;

  -- Check idempotency
  SELECT response_payload INTO v_existing_idem
  FROM public.action_idempotency
  WHERE idempotency_key = p_idempotency_key;

  IF FOUND THEN
    RETURN v_existing_idem;
  END IF;

  IF v_game.phase <> 'team_setup' OR v_game.seating_locked THEN
    RAISE EXCEPTION 'SEATING_LOCKED';
  END IF;

  IF v_game.version <> p_expected_version THEN
    RAISE EXCEPTION 'VERSION_CONFLICT';
  END IF;

  SELECT * INTO v_player
  FROM public.room_players
  WHERE room_id = p_room_id AND user_id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_IN_ROOM';
  END IF;

  -- Ensure target seat is not occupied by another player
  IF EXISTS (
    SELECT 1 FROM public.room_players
    WHERE room_id = p_room_id
      AND seat_index = p_seat_index
      AND id <> v_player.id
  ) THEN
    RAISE EXCEPTION 'SEAT_OCCUPIED';
  END IF;

  UPDATE public.room_players
  SET seat_index = p_seat_index
  WHERE id = v_player.id;

  UPDATE public.games
  SET version = version + 1,
      updated_at = now()
  WHERE id = v_game.id;

  v_result := jsonb_build_object(
    'ok', true,
    'playerId', v_player.id,
    'seatIndex', p_seat_index,
    'version', v_game.version + 1
  );

  INSERT INTO public.action_idempotency (idempotency_key, game_id, user_id, action_type, response_payload)
  VALUES (p_idempotency_key, v_game.id, p_user_id, 'select_seat', v_result);

  RETURN v_result;
END;
$$;

-- Atomic game state lock + version bump helper for server-side transactions
CREATE OR REPLACE FUNCTION public.rpc_claim_action_lock(
  p_game_id uuid,
  p_user_id uuid,
  p_action_type text,
  p_expected_version bigint,
  p_idempotency_key uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_game public.games%ROWTYPE;
  v_existing_idem jsonb;
BEGIN
  SELECT * INTO v_game
  FROM public.games
  WHERE id = p_game_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'GAME_NOT_FOUND';
  END IF;

  SELECT response_payload INTO v_existing_idem
  FROM public.action_idempotency
  WHERE idempotency_key = p_idempotency_key;

  IF FOUND THEN
    RETURN jsonb_build_object('duplicate', true, 'cached', v_existing_idem);
  END IF;

  IF p_expected_version IS NOT NULL AND v_game.version <> p_expected_version THEN
    RAISE EXCEPTION 'VERSION_CONFLICT';
  END IF;

  RETURN jsonb_build_object('duplicate', false, 'version', v_game.version);
END;
$$;
