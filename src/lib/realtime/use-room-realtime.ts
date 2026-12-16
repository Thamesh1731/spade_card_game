"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import type { Card } from "@/engine";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import type { PublicGameView } from "@/server/realtime-broadcaster";
import {
  getPrivateHandChannelName,
  getPublicRoomChannelName,
  type PrivateHandEvent,
  type PublicRoomEvent,
  type RealtimeConnectionStatus,
} from "./types";
import {
  applyAuthoritativeRecovery,
  applyPrivateHandRealtimeEvent,
  applyPublicRealtimeEvent,
  createInitialSyncState,
  type SyncState,
} from "./version-sync";

export interface UseRoomRealtimeOptions {
  readonly roomId: string;
  readonly userId: string;
  readonly enabled?: boolean;
}

export function useRoomRealtime({
  roomId,
  userId,
  enabled = true,
}: UseRoomRealtimeOptions) {
  const [syncState, setSyncState] = useState<SyncState>(createInitialSyncState);
  const stateRef = useRef<SyncState>(syncState);
  stateRef.current = syncState;

  const isRecoveringRef = useRef(false);
  const channelsRef = useRef<{
    publicChannel: RealtimeChannel | null;
    privateChannel: RealtimeChannel | null;
  }>({ publicChannel: null, privateChannel: null });

  const recoverAuthoritativeState = useCallback(async () => {
    if (isRecoveringRef.current) return;
    isRecoveringRef.current = true;
    try {
      let authHeaders: Record<string, string> = {};
      try {
        const supabase = createBrowserSupabaseClient();
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (session?.access_token) {
          authHeaders = { Authorization: `Bearer ${session.access_token}` };
        }
      } catch {
        // Fallback to cookies
      }

      // Attempt atomic POST reconnect first (clears temporary bot takeover if active)
      const reconnectRes = await fetch(`/api/rooms/${roomId}/reconnect`, {
        method: "POST",
        headers: authHeaders,
        cache: "no-store",
      });

      if (reconnectRes.ok) {
        const data = (await reconnectRes.json()) as {
          version: number;
          publicState: PublicGameView;
          hand: readonly Card[];
        };
        setSyncState((prev) =>
          applyAuthoritativeRecovery(prev, {
            version: data.version,
            publicState: data.publicState,
            privateHand: data.hand,
          })
        );
        return;
      }

      // Fallback to read-only state + hand endpoints
      const [stateRes, handRes] = await Promise.all([
        fetch(`/api/rooms/${roomId}/state`, {
          headers: authHeaders,
          cache: "no-store",
        }),
        fetch(`/api/rooms/${roomId}/hand`, {
          headers: authHeaders,
          cache: "no-store",
        }),
      ]);

      if (!stateRes.ok || !handRes.ok) {
        return;
      }

      const stateData = (await stateRes.json()) as {
        version: number;
        publicState: PublicGameView;
      };
      const handData = (await handRes.json()) as {
        hand: readonly Card[];
      };

      setSyncState((prev) =>
        applyAuthoritativeRecovery(prev, {
          version: stateData.version,
          publicState: stateData.publicState,
          privateHand: handData.hand,
        })
      );
    } finally {
      isRecoveringRef.current = false;
    }
  }, [roomId]);

  useEffect(() => {
    if (!enabled || !roomId || !userId) return;

    const supabase = createBrowserSupabaseClient();
    let unmounted = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const setStatus = (connectionStatus: RealtimeConnectionStatus) => {
      if (unmounted) return;
      setSyncState((prev) => ({ ...prev, connectionStatus }));
    };

    const cleanupChannels = async () => {
      const { publicChannel, privateChannel } = channelsRef.current;
      channelsRef.current = { publicChannel: null, privateChannel: null };
      if (publicChannel) {
        await supabase.removeChannel(publicChannel);
      }
      if (privateChannel) {
        await supabase.removeChannel(privateChannel);
      }
    };

    const subscribe = async () => {
      await cleanupChannels();
      if (unmounted) return;

      setStatus("connecting");
      await recoverAuthoritativeState();

      const publicChannel = supabase.channel(getPublicRoomChannelName(roomId), {
        config: { presence: { key: userId } },
      });

      publicChannel
        .on("broadcast", { event: "room_update" }, ({ payload }) => {
          if (unmounted) return;
          const event = payload as PublicRoomEvent & {
            publicState: PublicGameView;
          };
          const outcome = applyPublicRealtimeEvent(
            stateRef.current,
            event,
            event.publicState
          );
          if (outcome.kind === "resync_required") {
            void recoverAuthoritativeState();
          } else if (outcome.kind === "applied") {
            setSyncState(outcome.state);
          }
        })
        .on("presence", { event: "sync" }, () => {
          if (unmounted) return;
          const presenceState = publicChannel.presenceState();
          const onlineUserIds = Object.keys(presenceState);
          setSyncState((prev) => ({ ...prev, onlineUserIds }));
        })
        .subscribe(async (status) => {
          if (unmounted) return;
          if (status === "SUBSCRIBED") {
            setStatus("connected");
            await publicChannel.track({
              userId,
              onlineAt: new Date().toISOString(),
            });
          } else if (
            status === "CHANNEL_ERROR" ||
            status === "TIMED_OUT" ||
            status === "CLOSED"
          ) {
            setStatus("reconnecting");
            if (!reconnectTimer) {
              reconnectTimer = setTimeout(() => {
                reconnectTimer = null;
                void subscribe();
              }, 2000);
            }
          }
        });

      const privateChannel = supabase.channel(
        getPrivateHandChannelName(roomId, userId)
      );

      privateChannel
        .on("broadcast", { event: "hand_update" }, ({ payload }) => {
          if (unmounted) return;
          const event = payload as PrivateHandEvent;
          setSyncState((prev) =>
            applyPrivateHandRealtimeEvent(prev, event, userId)
          );
        })
        .subscribe();

      channelsRef.current = { publicChannel, privateChannel };
    };

    const handleOnline = () => {
      if (!unmounted) {
        setStatus("reconnecting");
        void recoverAuthoritativeState();
      }
    };

    const handleOffline = () => {
      if (!unmounted) {
        setStatus("disconnected");
      }
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    void subscribe();

    // Server-side heartbeat every 8s (well inside the 20s disconnect grace period)
    const heartbeatTimer = setInterval(async () => {
      if (!unmounted && navigator.onLine) {
        let authHeaders: Record<string, string> = {};
        try {
          const {
            data: { session },
          } = await supabase.auth.getSession();
          if (session?.access_token) {
            authHeaders = { Authorization: `Bearer ${session.access_token}` };
          }
        } catch {}
        void fetch(`/api/rooms/${roomId}/heartbeat`, {
          method: "POST",
          headers: authHeaders,
        }).catch(() => undefined);
      }
    }, 8000);

    return () => {
      unmounted = true;
      clearInterval(heartbeatTimer);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      void cleanupChannels();
    };
  }, [enabled, roomId, userId, recoverAuthoritativeState]);

  return {
    ...syncState,
    recoverAuthoritativeState,
  };
}
