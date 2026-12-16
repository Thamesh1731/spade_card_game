import { requireAuthenticatedUser } from "@/lib/supabase/server";
import { jsonError, jsonOk } from "@/server/http";
import { createRouteService, handleRouteError } from "@/server/route-helper";

export async function POST(
  _request: Request,
  context: { params: Promise<{ roomId: string }> }
) {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return jsonError("UNAUTHORIZED", auth.error, auth.status);

  const { roomId } = await context.params;
  try {
    const { repo, broadcaster } = createRouteService();
    const result = await repo.leaveRoom(auth.user.id, roomId);
    const ctx = await repo.loadGameContext(roomId);
    if (ctx) {
      const { getPublicGameView } = await import("@/engine");
      await broadcaster.broadcastPublicEvent(
        {
          type: "player_left",
          roomId,
          version: ctx.version,
          phase: ctx.state.phase,
          timestamp: new Date().toISOString(),
        },
        getPublicGameView(ctx.state)
      );
    }
    return jsonOk(result);
  } catch (error) {
    return handleRouteError(error);
  }
}
