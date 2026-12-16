import { jsonOk } from "@/server/http";
import {
  createRouteService,
  withAuthenticatedMutation,
} from "@/server/route-helper";

interface StartBody {
  expectedVersion?: number;
  idempotencyKey?: string;
}

export async function POST(
  request: Request,
  context: { params: Promise<{ roomId: string }> }
) {
  const { roomId } = await context.params;
  return withAuthenticatedMutation<StartBody>(
    request,
    async ({ userId, expectedVersion, idempotencyKey }) => {
      const { service, botOrchestrator } = createRouteService();
      const result = await service.startGame({
        roomId,
        userId,
        expectedVersion,
        idempotencyKey,
      });
      await botOrchestrator.advanceBotsForRoom(roomId);
      return jsonOk(result);
    }
  );
}
