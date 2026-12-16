import type { Card } from "@/engine";
import { jsonError, jsonOk } from "@/server/http";
import {
  createRouteService,
  withAuthenticatedMutation,
} from "@/server/route-helper";

interface PlayBody {
  card?: Card;
  expectedVersion?: number;
  idempotencyKey?: string;
}

export async function POST(
  request: Request,
  context: { params: Promise<{ roomId: string }> }
) {
  const { roomId } = await context.params;
  return withAuthenticatedMutation<PlayBody>(
    request,
    async ({ userId, body, expectedVersion, idempotencyKey }) => {
      if (
        !body.card ||
        typeof body.card.id !== "string" ||
        typeof body.card.suit !== "string" ||
        typeof body.card.rank !== "string" ||
        typeof body.card.deckNumber !== "number"
      ) {
        return jsonError("INVALID_CARD", "Valid card object is required.", 400);
      }
      const { service, botOrchestrator } = createRouteService();
      const result = await service.playCard({
        roomId,
        userId,
        card: body.card,
        expectedVersion,
        idempotencyKey,
      });
      await botOrchestrator.advanceBotsForRoom(roomId);
      return jsonOk(result);
    }
  );
}
