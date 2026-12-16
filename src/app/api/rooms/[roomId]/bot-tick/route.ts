import { requireAuthenticatedUser } from "@/lib/supabase/server";
import { jsonError, jsonOk } from "@/server/http";
import { createRouteService, handleRouteError } from "@/server/route-helper";

/**
 * Serverless-safe bot progression endpoint.
 * Advances any pending bot turns (permanent bots or temporary disconnection takeovers).
 */
export async function POST(
  _request: Request,
  context: { params: Promise<{ roomId: string }> }
) {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return jsonError("UNAUTHORIZED", auth.error, auth.status);

  const { roomId } = await context.params;
  try {
    const { repo, botOrchestrator } = createRouteService();
    const ctx = await repo.loadGameContext(roomId);
    if (!ctx) return jsonError("ROOM_NOT_FOUND", "Room not found.", 404);
    if (!ctx.playerIdByUserId.has(auth.user.id)) {
      return jsonError("FORBIDDEN", "You are not a member of this room.", 403);
    }

    const result = await botOrchestrator.advanceBotsForRoom(roomId);
    return jsonOk(result);
  } catch (error) {
    return handleRouteError(error);
  }
}
