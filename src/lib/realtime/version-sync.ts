import type { Card } from "@/engine";
import type { PublicGameView } from "@/server/realtime-broadcaster";
import type {
  PrivateHandEvent,
  PublicRoomEvent,
  RealtimeConnectionStatus,
} from "./types";

export interface SyncState {
  readonly version: number;
  readonly publicState: PublicGameView | null;
  readonly privateHand: readonly Card[];
  readonly connectionStatus: RealtimeConnectionStatus;
  readonly onlineUserIds: readonly string[];
}

export type PublicEventOutcome =
  | { readonly kind: "applied"; readonly state: SyncState }
  | { readonly kind: "ignored_stale"; readonly state: SyncState }
  | { readonly kind: "resync_required"; readonly state: SyncState };

export function createInitialSyncState(): SyncState {
  return {
    version: 0,
    publicState: null,
    privateHand: [],
    connectionStatus: "connecting",
    onlineUserIds: [],
  };
}

/**
 * Pure version-aware handler for incoming public Realtime events:
 * - Ignores duplicate or out-of-order stale events (`event.version <= state.version`).
 * - Applies sequential updates (`event.version === state.version + 1`).
 * - Signals `resync_required` on any version gap (`event.version > state.version + 1`).
 */
export function applyPublicRealtimeEvent(
  state: SyncState,
  event: PublicRoomEvent,
  incomingPublicState: PublicGameView
): PublicEventOutcome {
  if (state.version === 0) {
    return {
      kind: "resync_required",
      state,
    };
  }

  if (event.version <= state.version) {
    return {
      kind: "ignored_stale",
      state,
    };
  }

  if (event.version > state.version + 1) {
    return {
      kind: "resync_required",
      state,
    };
  }

  return {
    kind: "applied",
    state: {
      ...state,
      version: event.version,
      publicState: incomingPublicState,
    },
  };
}

/**
 * Applies a private hand event only if it is scoped to `authenticatedUserId`
 * and is not older than the client's current version.
 */
export function applyPrivateHandRealtimeEvent(
  state: SyncState,
  event: PrivateHandEvent,
  authenticatedUserId: string
): SyncState {
  if (event.userId !== authenticatedUserId) {
    return state;
  }
  if (event.version < state.version) {
    return state;
  }
  return {
    ...state,
    privateHand: event.hand,
  };
}

/**
 * Applies authoritative state & private hand recovered from the REST APIs.
 */
export function applyAuthoritativeRecovery(
  state: SyncState,
  params: {
    version: number;
    publicState: PublicGameView;
    privateHand: readonly Card[];
  }
): SyncState {
  return {
    ...state,
    version: params.version,
    publicState: params.publicState,
    privateHand: params.privateHand,
  };
}
