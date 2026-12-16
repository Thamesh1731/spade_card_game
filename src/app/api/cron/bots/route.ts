import { jsonError, jsonOk } from "@/server/http";
import { createRouteService, handleRouteError } from "@/server/route-helper";

/**
 * Vercel Cron endpoint for scheduled bot progression and disconnect-timeout sweeps.
 * Protected by server-only `CRON_SECRET`.
 */
export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = request.headers.get("authorization");

  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return jsonError("UNAUTHORIZED", "Invalid or missing cron authorization.", 401);
  }

  try {
    const { botOrchestrator } = createRouteService();
    const summary = await botOrchestrator.processAllActiveRooms();
    return jsonOk({ ok: true, ...summary });
  } catch (error) {
    return handleRouteError(error);
  }
}
