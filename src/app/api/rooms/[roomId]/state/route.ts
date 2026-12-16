import { requireAuthenticatedUser } from "@/lib/supabase/server";
import { jsonError, jsonOk } from "@/server/http";
import { createRouteService, handleRouteError } from "@/server/route-helper";

export async function GET(
  _request: Request,
  context: { params: Promise<{ roomId: string }> }
) {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return jsonError("UNAUTHORIZED", auth.error, auth.status);

  const { roomId } = await context.params;
  try {
    const { service } = createRouteService();
    const result = await service.getPublicState(roomId, auth.user.id);
    return jsonOk(result);
  } catch (error) {
    return handleRouteError(error);
  }
}
