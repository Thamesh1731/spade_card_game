import { jsonError, jsonOk } from "@/server/http";
import {
  createRouteService,
  withAuthenticatedMutation,
} from "@/server/route-helper";

interface TeamBody {
  teamId?: string;
  targetPlayerId?: string;
  expectedVersion?: number;
  idempotencyKey?: string;
}

export async function POST(
  request: Request,
  context: { params: Promise<{ roomId: string }> }
) {
  const { roomId } = await context.params;
  return withAuthenticatedMutation<TeamBody>(
    request,
    async ({ userId, body, expectedVersion, idempotencyKey }) => {
      if (!body.teamId || typeof body.teamId !== "string") {
        return jsonError("INVALID_TEAM_ID", "teamId is required.", 400);
      }
      const { service } = createRouteService();
      const result = await service.assignTeam({
        roomId,
        actorUserId: userId,
        targetPlayerId: body.targetPlayerId,
        teamId: body.teamId,
        expectedVersion,
        idempotencyKey,
      });
      return jsonOk(result);
    }
  );
}
