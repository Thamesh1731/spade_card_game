import { NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/supabase/server";
import { BotOrchestrator } from "./bot-orchestrator";
import { RepositoryError, SupabaseGameRepository } from "./game-repository";
import { GameService } from "./game-service";
import { jsonError, parseJsonBody, validateIdempotencyKey } from "./http";
import { SupabaseRealtimeBroadcaster } from "./realtime-broadcaster";
import { serverRng } from "./rng";

export function createRouteService() {
  const repo = new SupabaseGameRepository();
  const broadcaster = new SupabaseRealtimeBroadcaster();
  const service = new GameService(repo, serverRng, broadcaster);
  const botOrchestrator = new BotOrchestrator(repo, serverRng, broadcaster);
  return { repo, service, broadcaster, botOrchestrator };
}

export function handleRouteError(error: unknown): NextResponse {
  if (error instanceof RepositoryError) {
    return jsonError(error.code, error.message, error.status);
  }
  const message =
    error instanceof Error ? error.message : "Unexpected server error.";
  return jsonError("INTERNAL_ERROR", message, 500);
}

export async function withAuthenticatedMutation<
  TBody extends { expectedVersion?: unknown; idempotencyKey?: unknown }
>(
  request: Request,
  handler: (ctx: {
    userId: string;
    displayName: string;
    body: TBody;
    expectedVersion: number;
    idempotencyKey: string;
  }) => Promise<NextResponse>
): Promise<NextResponse> {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) {
    return jsonError("UNAUTHORIZED", auth.error, auth.status);
  }

  const parsed = await parseJsonBody<TBody>(request);
  if (!parsed.ok) return parsed.response;

  const { expectedVersion, idempotencyKey } = parsed.data;
  if (
    typeof expectedVersion !== "number" ||
    !Number.isInteger(expectedVersion) ||
    expectedVersion < 1
  ) {
    return jsonError(
      "INVALID_VERSION",
      "expectedVersion must be a positive integer.",
      400
    );
  }
  if (!validateIdempotencyKey(idempotencyKey)) {
    return jsonError(
      "INVALID_IDEMPOTENCY_KEY",
      "idempotencyKey must be a valid UUID.",
      400
    );
  }

  const displayName =
    (auth.user.user_metadata?.display_name as string | undefined) ??
    auth.user.email?.split("@")[0] ??
    `Player-${auth.user.id.slice(0, 6)}`;

  try {
    return await handler({
      userId: auth.user.id,
      displayName,
      body: parsed.data,
      expectedVersion,
      idempotencyKey,
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
