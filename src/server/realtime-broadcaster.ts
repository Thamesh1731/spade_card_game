import type { getPublicGameView } from "@/engine";
import {
  getPrivateHandChannelName,
  getPublicRoomChannelName,
  type PrivateHandEvent,
  type PublicRoomEvent,
} from "@/lib/realtime/types";
import { createServiceRoleClient } from "@/lib/supabase/server";

export type PublicGameView = ReturnType<typeof getPublicGameView>;

export interface RealtimeBroadcaster {
  broadcastPublicEvent(
    event: PublicRoomEvent,
    publicState: PublicGameView
  ): Promise<void>;
  sendPrivateHand(event: PrivateHandEvent): Promise<void>;
}

export class NoopRealtimeBroadcaster implements RealtimeBroadcaster {
  async broadcastPublicEvent(): Promise<void> {}
  async sendPrivateHand(): Promise<void> {}
}

/**
 * Server-side Supabase Realtime broadcaster.
 * Sends public state notifications to `room:{roomId}:public` (never containing private hands)
 * and private hand updates strictly to `room:{roomId}:hand:{userId}`.
 */
export class SupabaseRealtimeBroadcaster implements RealtimeBroadcaster {
  async broadcastPublicEvent(
    event: PublicRoomEvent,
    publicState: PublicGameView
  ): Promise<void> {
    try {
      const supabase = createServiceRoleClient();
      const channel = supabase.channel(getPublicRoomChannelName(event.roomId));
      await channel.httpSend("room_update", {
        ...event,
        publicState,
      });
      await supabase.removeChannel(channel);
    } catch {
      // Realtime broadcast failure must not roll back an already-committed DB transaction;
      // clients recover via version checks + /api/rooms/[roomId]/state.
    }
  }

  async sendPrivateHand(event: PrivateHandEvent): Promise<void> {
    try {
      const supabase = createServiceRoleClient();
      const channel = supabase.channel(
        getPrivateHandChannelName(event.roomId, event.userId)
      );
      await channel.httpSend("hand_update", event);
      await supabase.removeChannel(channel);
    } catch {
      // Client recovers private hand via GET /api/rooms/[roomId]/hand.
    }
  }
}
