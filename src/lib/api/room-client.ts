import type { BotDifficulty, Card } from "@/engine";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import type { PublicGameView } from "@/server/realtime-broadcaster";

export class ApiClientError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: number
  ) {
    super(message);
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  let authHeaders: Record<string, string> = {};
  try {
    const supabase = createBrowserSupabaseClient();
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (session?.access_token) {
      authHeaders = { Authorization: `Bearer ${session.access_token}` };
    }
  } catch {
    // Fallback to cookie-based auth when browser Supabase env is not initialized (e.g., mocked tests)
  }

  const res = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...authHeaders,
      ...(init?.headers ?? {}),
    },
  });

  const data = (await res.json().catch(() => ({}))) as {
    error?: { code?: string; message?: string };
  } & T;

  if (!res.ok) {
    throw new ApiClientError(
      data.error?.code ?? "REQUEST_FAILED",
      data.error?.message ?? `Request failed (${res.status})`,
      res.status
    );
  }

  return data;
}

export interface RoomStateResponse {
  roomId: string;
  roomCode: string;
  roomStatus: "lobby" | "in_progress" | "completed";
  hostUserId: string;
  myPlayerId: string;
  version: number;
  publicState: PublicGameView;
}

export const roomApi = {
  createRoom(params: { teamCount: number; displayName?: string }) {
    return requestJson<{
      roomId: string;
      roomCode: string;
      gameId: string;
      playerId: string;
    }>("/api/rooms", {
      method: "POST",
      body: JSON.stringify(params),
    });
  },

  joinRoom(params: { code: string; displayName?: string }) {
    return requestJson<{
      roomId: string;
      roomCode: string;
      gameId: string;
      playerId: string;
      alreadyJoined: boolean;
    }>("/api/rooms/join", {
      method: "POST",
      body: JSON.stringify(params),
    });
  },

  leaveRoom(roomId: string) {
    return requestJson<{ left: boolean }>(`/api/rooms/${roomId}/leave`, {
      method: "POST",
    });
  },

  fetchPublicState(roomId: string) {
    return requestJson<RoomStateResponse>(`/api/rooms/${roomId}/state`, {
      cache: "no-store",
    });
  },

  fetchPrivateHand(roomId: string) {
    return requestJson<{
      roomId: string;
      playerId: string;
      roundNumber: number;
      hand: Card[];
    }>(`/api/rooms/${roomId}/hand`, {
      cache: "no-store",
    });
  },

  assignTeam(params: {
    roomId: string;
    teamId: string;
    targetPlayerId?: string;
    expectedVersion: number;
  }) {
    return requestJson<{ ok: boolean; version: number; publicState: PublicGameView }>(
      `/api/rooms/${params.roomId}/team`,
      {
        method: "POST",
        body: JSON.stringify({
          teamId: params.teamId,
          targetPlayerId: params.targetPlayerId,
          expectedVersion: params.expectedVersion,
          idempotencyKey: crypto.randomUUID(),
        }),
      }
    );
  },

  selectSeat(params: {
    roomId: string;
    seatIndex: number;
    targetPlayerId?: string;
    expectedVersion: number;
  }) {
    return requestJson<{ playerId: string; seatIndex: number; version: number }>(
      `/api/rooms/${params.roomId}/seat`,
      {
        method: "POST",
        body: JSON.stringify({
          seatIndex: params.seatIndex,
          targetPlayerId: params.targetPlayerId,
          expectedVersion: params.expectedVersion,
          idempotencyKey: crypto.randomUUID(),
        }),
      }
    );
  },

  addBot(params: { roomId: string; difficulty: BotDifficulty; name?: string }) {
    return requestJson<{ playerId: string }>(`/api/rooms/${params.roomId}/bots`, {
      method: "POST",
      body: JSON.stringify(params),
    });
  },

  removeBot(params: { roomId: string; playerId: string }) {
    return requestJson<{ removed: boolean }>(`/api/rooms/${params.roomId}/bots`, {
      method: "DELETE",
      body: JSON.stringify({ playerId: params.playerId }),
    });
  },

  triggerBotTick(roomId: string) {
    return requestJson<{ stepsExecuted: number; finalPhase: string | null }>(
      `/api/rooms/${roomId}/bot-tick`,
      { method: "POST" }
    );
  },

  startGame(params: { roomId: string; expectedVersion: number }) {
    return requestJson<{ ok: boolean; version: number; publicState: PublicGameView }>(
      `/api/rooms/${params.roomId}/start`,
      {
        method: "POST",
        body: JSON.stringify({
          expectedVersion: params.expectedVersion,
          idempotencyKey: crypto.randomUUID(),
        }),
      }
    );
  },

  voteLeader(params: {
    roomId: string;
    candidatePlayerId: string;
    expectedVersion: number;
  }) {
    return requestJson<{ ok: boolean; version: number; publicState: PublicGameView }>(
      `/api/rooms/${params.roomId}/vote`,
      {
        method: "POST",
        body: JSON.stringify({
          candidatePlayerId: params.candidatePlayerId,
          expectedVersion: params.expectedVersion,
          idempotencyKey: crypto.randomUUID(),
        }),
      }
    );
  },

  submitBid(params: {
    roomId: string;
    teamId: string;
    bidAmount: number;
    expectedVersion: number;
  }) {
    return requestJson<{ ok: boolean; version: number; publicState: PublicGameView }>(
      `/api/rooms/${params.roomId}/bid`,
      {
        method: "POST",
        body: JSON.stringify({
          teamId: params.teamId,
          bidAmount: params.bidAmount,
          expectedVersion: params.expectedVersion,
          idempotencyKey: crypto.randomUUID(),
        }),
      }
    );
  },

  playCard(params: {
    roomId: string;
    card: Card;
    expectedVersion: number;
  }) {
    return requestJson<{ ok: boolean; version: number; publicState: PublicGameView }>(
      `/api/rooms/${params.roomId}/play`,
      {
        method: "POST",
        body: JSON.stringify({
          card: params.card,
          expectedVersion: params.expectedVersion,
          idempotencyKey: crypto.randomUUID(),
        }),
      }
    );
  },
};
