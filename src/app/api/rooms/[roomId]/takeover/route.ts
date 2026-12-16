import { getPublicGameView, type BotDifficulty } from "@/engine";
import { requireAuthenticatedUser } from "@/lib/supabase/server";
import { jsonError, jsonOk, parseJsonBody } from "@/server/http";
import { createRouteService, handleRouteError } from "@/server/route-helper";

interface TakeoverBody {
  playerId?: string;
  active?: boolean;
  difficulty?: BotDifficulty;
}

/**
 * Enables or clears temporary bot takeover for a disconnected human player
 * while preserving their seat, team, hand, and cumulative score.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ roomId: string }> }
) {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return jsonError("UNAUTHORIZED", auth.error, auth.status);

  const { roomId } = await context.params;
  const parsed = await parseJsonBody<TakeoverBody>(request);
  if (!parsed.ok) return parsed.response;

  try {
    const { repo, broadcaster, botOrchestrator } = createRouteService();
    const ctx = await repo.loadGameContext(roomId);
    if (!ctx) return jsonError("ROOM_NOT_FOUND", "Room not found.", 404);

    const callerPlayerId = ctx.playerIdByUserId.get(auth.user.id);
    if (!callerPlayerId) {
      return jsonError("FORBIDDEN", "You are not a member of this room.", 403);
    }

    const targetPlayerId = parsed.data.playerId ?? callerPlayerId;
    if (
      targetPlayerId !== callerPlayerId &&
      ctx.hostUserId !== auth.user.id
    ) {
      return jsonError(
        "FORBIDDEN",
        "Only the host or the player themselves can toggle temporary bot takeover.",
        403
      );
    }

    const active = parsed.data.active ?? true;
    await repo.setTemporaryBotTakeover({
      roomId,
      playerId: targetPlayerId,
      active,
      difficulty: parsed.data.difficulty ?? "normal",
    });

    const updated = await repo.loadGameContext(roomId);
    if (updated) {
      await broadcaster.broadcastPublicEvent(
        {
          type: "player_presence",
          roomId,
          version: updated.version,
          phase: updated.state.phase,
          timestamp: new Date().toISOString(),
        },
        getPublicGameView(updated.state)
      );
    }

    if (active) {
      await botOrchestrator.advanceBotsForRoom(roomId);
    }

    return jsonOk({ ok: true, playerId: targetPlayerId, active });
  } catch (error) {
    return handleRouteError(error);
  }
}
