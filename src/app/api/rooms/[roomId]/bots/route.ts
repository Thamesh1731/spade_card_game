import { getPublicGameView, type BotDifficulty } from "@/engine";
import { requireAuthenticatedUser } from "@/lib/supabase/server";
import { jsonError, jsonOk, parseJsonBody } from "@/server/http";
import { createRouteService, handleRouteError } from "@/server/route-helper";

interface AddBotBody {
  name?: string;
  difficulty?: BotDifficulty;
}

interface RemoveBotBody {
  playerId?: string;
}

const VALID_DIFFICULTIES = new Set<BotDifficulty>(["easy", "normal", "hard"]);

export async function POST(
  request: Request,
  context: { params: Promise<{ roomId: string }> }
) {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return jsonError("UNAUTHORIZED", auth.error, auth.status);

  const { roomId } = await context.params;
  const parsed = await parseJsonBody<AddBotBody>(request);
  if (!parsed.ok) return parsed.response;

  const difficulty = parsed.data.difficulty ?? "normal";
  if (!VALID_DIFFICULTIES.has(difficulty)) {
    return jsonError("INVALID_DIFFICULTY", "Difficulty must be easy, normal, or hard.", 400);
  }

  try {
    const { repo, broadcaster } = createRouteService();
    const ctx = await repo.loadGameContext(roomId);
    if (!ctx) return jsonError("ROOM_NOT_FOUND", "Room not found.", 404);
    if (ctx.hostUserId !== auth.user.id) {
      return jsonError("FORBIDDEN", "Only the room host can add AI bots.", 403);
    }

    const botCount = ctx.state.players.filter((p) => p.isBot).length;
    const botName =
      parsed.data.name?.trim().slice(0, 30) ||
      `AI Bot ${botCount + 1} (${difficulty})`;

    const res = await repo.addBotPlayer({ roomId, botName, difficulty });
    const updatedCtx = await repo.loadGameContext(roomId);
    if (updatedCtx) {
      await broadcaster.broadcastPublicEvent(
        {
          type: "player_joined",
          roomId,
          version: updatedCtx.version,
          phase: updatedCtx.state.phase,
          timestamp: new Date().toISOString(),
        },
        getPublicGameView(updatedCtx.state)
      );
    }
    return jsonOk(res, 201);
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ roomId: string }> }
) {
  const auth = await requireAuthenticatedUser();
  if (!auth.ok) return jsonError("UNAUTHORIZED", auth.error, auth.status);

  const { roomId } = await context.params;
  const parsed = await parseJsonBody<RemoveBotBody>(request);
  if (!parsed.ok) return parsed.response;

  if (!parsed.data.playerId) {
    return jsonError("INVALID_PLAYER_ID", "playerId is required.", 400);
  }

  try {
    const { repo, broadcaster } = createRouteService();
    const ctx = await repo.loadGameContext(roomId);
    if (!ctx) return jsonError("ROOM_NOT_FOUND", "Room not found.", 404);
    if (ctx.hostUserId !== auth.user.id) {
      return jsonError("FORBIDDEN", "Only the room host can remove AI bots.", 403);
    }

    const res = await repo.removeBotPlayer(roomId, parsed.data.playerId);
    const updatedCtx = await repo.loadGameContext(roomId);
    if (updatedCtx) {
      await broadcaster.broadcastPublicEvent(
        {
          type: "player_left",
          roomId,
          version: updatedCtx.version,
          phase: updatedCtx.state.phase,
          timestamp: new Date().toISOString(),
        },
        getPublicGameView(updatedCtx.state)
      );
    }
    return jsonOk(res);
  } catch (error) {
    return handleRouteError(error);
  }
}
