import { requireAuthenticatedUser } from "@/lib/supabase/server";
import { jsonError, jsonOk } from "@/server/http";
import { createRouteService, handleRouteError } from "@/server/route-helper";

/**
 * Authenticated heartbeat endpoint updating server-side `last_seen_at`
 * for the 20-second disconnect grace period.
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
    const result = await service.recordHeartbeat(roomId, auth.user.id);
    return jsonOk(result);
  } catch (error) {
    return handleRouteError(error);
  }
}
