import { jsonOk } from "@/server/http";
import {
  createRouteService,
  withAuthenticatedMutation,
} from "@/server/route-helper";

interface DealerBody {
  expectedVersion?: number;
  idempotencyKey?: string;
}

export async function POST(
  request: Request,
  context: { params: Promise<{ roomId: string }> }
) {
  const { roomId } = await context.params;
  return withAuthenticatedMutation<DealerBody>(
    request,
    async ({ userId, expectedVersion, idempotencyKey }) => {
      const { service } = createRouteService();
      const result = await service.runDealerSelection({
        roomId,
        userId,
        expectedVersion,
        idempotencyKey,
      });
      return jsonOk(result);
    }
  );
}
