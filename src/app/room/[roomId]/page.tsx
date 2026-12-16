"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { GameTableScreen } from "@/components/game-table/GameTableScreen";
import { LobbyScreen } from "@/components/lobby/LobbyScreen";
import { DealerSelectionOverlay } from "@/components/overlays/DealerSelectionOverlay";
import { LeaderElectionOverlay } from "@/components/overlays/LeaderElectionOverlay";
import { RoundSummaryModal } from "@/components/overlays/RoundSummaryModal";
import { ApiClientError, roomApi, type RoomStateResponse } from "@/lib/api/room-client";
import { useRoomRealtime } from "@/lib/realtime/use-room-realtime";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";

export default function RoomPage() {
  const params = useParams<{ roomId: string }>();
  const router = useRouter();
  const roomId = params.roomId;

  const [userId, setUserId] = useState<string | null>(null);
  const [initialMeta, setInitialMeta] = useState<RoomStateResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        const supabase = createBrowserSupabaseClient();
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) {
          router.push("/");
          return;
        }
        if (!active) return;
        setUserId(user.id);

        const state = await roomApi.fetchPublicState(roomId);
        if (!active) return;
        setInitialMeta(state);
      } catch (err) {
        if (!active) return;
        setLoadError(
          err instanceof ApiClientError ? err.message : "Failed to load room."
        );
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, [roomId, router]);

  const realtime = useRoomRealtime({
    roomId,
    userId: userId ?? "",
    enabled: Boolean(userId && initialMeta),
  });

  if (loadError) {
    return (
      <main className="felt-surface flex min-h-[100dvh] items-center justify-center p-4">
        <div className="casino-panel max-w-md rounded-2xl p-6 text-center">
          <h1 className="text-xl font-bold text-rose-300">Unable to Enter Room</h1>
          <p className="mt-2 text-sm text-slate-300">{loadError}</p>
          <button
            type="button"
            onClick={() => router.push("/")}
            className="mt-4 rounded-xl bg-amber-500 px-5 py-2 text-sm font-bold text-slate-950"
          >
            Return Home
          </button>
        </div>
      </main>
    );
  }

  if (!userId || !initialMeta) {
    return (
      <main className="felt-surface flex min-h-[100dvh] items-center justify-center p-4">
        <div className="casino-panel rounded-2xl px-6 py-4 text-sm text-amber-200">
          Loading table...
        </div>
      </main>
    );
  }

  const publicState = realtime.publicState ?? initialMeta.publicState;
  const version = realtime.version || initialMeta.version;

  if (publicState.phase === "team_setup") {
    return (
      <LobbyScreen
        roomId={roomId}
        roomCode={initialMeta.roomCode}
        hostUserId={initialMeta.hostUserId}
        currentUserId={userId}
        myPlayerId={initialMeta.myPlayerId}
        version={version}
        publicState={publicState}
        connectionStatus={realtime.connectionStatus}
        onlineUserIds={realtime.onlineUserIds}
        onRecover={realtime.recoverAuthoritativeState}
        onLeftRoom={() => router.push("/")}
      />
    );
  }

  if (publicState.phase === "leader_election") {
    return (
      <LeaderElectionOverlay
        roomId={roomId}
        myPlayerId={initialMeta.myPlayerId}
        version={version}
        publicState={publicState}
      />
    );
  }

  if (publicState.phase === "dealer_selection") {
    return <DealerSelectionOverlay />;
  }

  if (publicState.phase === "completed") {
    return <RoundSummaryModal publicState={publicState} />;
  }

  return (
    <GameTableScreen
      roomId={roomId}
      roomCode={initialMeta.roomCode}
      myPlayerId={initialMeta.myPlayerId}
      version={version}
      publicState={publicState}
      privateHand={realtime.privateHand}
      connectionStatus={realtime.connectionStatus}
      onRecover={realtime.recoverAuthoritativeState}
    />
  );
}
