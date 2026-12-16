import { jsonError, jsonOk } from "@/server/http";
import {
  createRouteService,
  withAuthenticatedMutation,
} from "@/server/route-helper";

interface BidBody {
  teamId?: string;
  bidAmount?: number;
  expectedVersion?: number;
  idempotencyKey?: string;
}

export async function POST(
  request: Request,
  context: { params: Promise<{ roomId: string }> }
) {
  const { roomId } = await context.params;
  return withAuthenticatedMutation<BidBody>(
    request,
    async ({ userId, body, expectedVersion, idempotencyKey }) => {
      if (!body.teamId || typeof body.teamId !== "string") {
        return jsonError("INVALID_TEAM_ID", "teamId is required.", 400);
      }
      if (typeof body.bidAmount !== "number" || !Number.isInteger(body.bidAmount)) {
        return jsonError("INVALID_BID_VALUE", "bidAmount must be an integer.", 400);
      }
      const { service, botOrchestrator } = createRouteService();
      const result = await service.submitBid({
        roomId,
        userId,
        teamId: body.teamId,
        bidAmount: body.bidAmount,
        expectedVersion,
        idempotencyKey,
      });
      await botOrchestrator.advanceBotsForRoom(roomId);
      return jsonOk(result);
    }
  );
}
