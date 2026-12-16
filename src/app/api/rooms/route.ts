import type { EngineConfig } from "@/engine";
import { requireAuthenticatedUser } from "@/lib/supabase/server";
import { jsonError, jsonOk, parseJsonBody } from "@/server/http";
import { createRouteService, handleRouteError } from "@/server/route-helper";

interface CreateRoomBody {
  teamCount?: number;
  displayName?: string;
  config?: Partial<EngineConfig>;
}

export async function POST(request: Request) {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return jsonError("UNAUTHORIZED", auth.error, auth.status);

  const parsed = await parseJsonBody<CreateRoomBody>(request);
  if (!parsed.ok) return parsed.response;

  const teamCount = parsed.data.teamCount ?? 2;
  const displayName =
    parsed.data.displayName ??
    (auth.user.user_metadata?.display_name as string | undefined) ??
    `Player-${auth.user.id.slice(0, 6)}`;

  try {
    const { repo } = createRouteService();
    const result = await repo.createRoom({
      hostUserId: auth.user.id,
      displayName,
      teamCount,
      config: parsed.data.config,
    });
    return jsonOk(result, 201);
  } catch (error) {
    return handleRouteError(error);
  }
}
