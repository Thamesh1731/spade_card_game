import { requireAuthenticatedUser } from "@/lib/supabase/server";
import { jsonError, jsonOk, parseJsonBody } from "@/server/http";
import { createRouteService, handleRouteError } from "@/server/route-helper";

interface JoinRoomBody {
  code?: string;
  displayName?: string;
}

export async function POST(request: Request) {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return jsonError("UNAUTHORIZED", auth.error, auth.status);

  const parsed = await parseJsonBody<JoinRoomBody>(request);
  if (!parsed.ok) return parsed.response;

  if (!parsed.data.code || typeof parsed.data.code !== "string") {
    return jsonError("INVALID_ROOM_CODE", "Room code is required.", 400);
  }

  const displayName =
    parsed.data.displayName ??
    (auth.user.user_metadata?.display_name as string | undefined) ??
    `Player-${auth.user.id.slice(0, 6)}`;

  try {
    const { repo, broadcaster } = createRouteService();
    const result = await repo.joinRoom(
      auth.user.id,
      displayName,
      parsed.data.code
    );
    const ctx = await repo.loadGameContext(result.roomId);
    if (ctx) {
      const { getPublicGameView } = await import("@/engine");
      await broadcaster.broadcastPublicEvent(
        {
          type: "player_joined",
          roomId: result.roomId,
          version: ctx.version,
          phase: ctx.state.phase,
          timestamp: new Date().toISOString(),
        },
        getPublicGameView(ctx.state)
      );
    }
    return jsonOk(result, 200);
  } catch (error) {
    return handleRouteError(error);
  }
}
