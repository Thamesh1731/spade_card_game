import { jsonError, jsonOk } from "@/server/http";
import {
  createRouteService,
  withAuthenticatedMutation,
} from "@/server/route-helper";

interface VoteBody {
  candidatePlayerId?: string;
  expectedVersion?: number;
  idempotencyKey?: string;
}

export async function POST(
  request: Request,
  context: { params: Promise<{ roomId: string }> }
) {
  const { roomId } = await context.params;
  return withAuthenticatedMutation<VoteBody>(
    request,
    async ({ userId, body, expectedVersion, idempotencyKey }) => {
      if (!body.candidatePlayerId || typeof body.candidatePlayerId !== "string") {
        return jsonError(
          "INVALID_CANDIDATE",
          "candidatePlayerId is required.",
          400
        );
      }
      const { service, botOrchestrator } = createRouteService();
      const result = await service.voteLeader({
        roomId,
        userId,
        candidatePlayerId: body.candidatePlayerId,
        expectedVersion,
        idempotencyKey,
      });
      await botOrchestrator.advanceBotsForRoom(roomId);
      return jsonOk(result);
    }
  );
}
