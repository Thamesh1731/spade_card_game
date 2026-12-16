import { jsonError, jsonOk } from "@/server/http";
import {
  createRouteService,
  withAuthenticatedMutation,
} from "@/server/route-helper";

interface SeatBody {
  seatIndex?: number;
  targetPlayerId?: string;
  expectedVersion?: number;
  idempotencyKey?: string;
}

export async function POST(
  request: Request,
  context: { params: Promise<{ roomId: string }> }
) {
  const { roomId } = await context.params;
  return withAuthenticatedMutation<SeatBody>(
    request,
    async ({ userId, body, expectedVersion, idempotencyKey }) => {
      if (typeof body.seatIndex !== "number" || !Number.isInteger(body.seatIndex)) {
        return jsonError("INVALID_SEAT_INDEX", "seatIndex must be an integer.", 400);
      }
      const { service } = createRouteService();
      const result = await service.selectSeat({
        roomId,
        userId,
        targetPlayerId: body.targetPlayerId,
        seatIndex: body.seatIndex,
        expectedVersion,
        idempotencyKey,
      });
      return jsonOk(result);
    }
  );
}
