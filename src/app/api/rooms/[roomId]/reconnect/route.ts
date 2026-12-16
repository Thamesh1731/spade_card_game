import { requireAuthenticatedUser } from "@/lib/supabase/server";
import { jsonError, jsonOk } from "@/server/http";
import { createRouteService, handleRouteError } from "@/server/route-helper";

/**
 * Authenticated POST reconnect endpoint:
 * - Verifies player identity, room membership, and seat ownership.
 * - Atomically transfers control from temporary bot takeover back to the human.
 * - Returns latest public state and private hand.
 */
export async function POST(
  _request: Request,
  context: { params: Promise<{ roomId: string }> }
) {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return jsonError("UNAUTHORIZED", auth.error, auth.status);

  const { roomId } = await context.params;
  try {
    const { service } = createRouteService();
    const result = await service.reconnectPlayer(roomId, auth.user.id);
    return jsonOk(result);
  } catch (error) {
    return handleRouteError(error);
  }
}
