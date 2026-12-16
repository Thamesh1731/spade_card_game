import type { Card, GamePhase } from "@/engine";

export type PublicRoomEventType =
  | "player_joined"
  | "player_left"
  | "player_presence"
  | "seat_updated"
  | "team_updated"
  | "game_started"
  | "leader_voted"
  | "dealer_selected"
  | "round_dealt"
  | "bid_submitted"
  | "card_played"
  | "trick_resolved"
  | "round_scored"
  | "game_completed";

export interface PublicRoomEvent {
  readonly type: PublicRoomEventType;
  readonly roomId: string;
  readonly version: number;
  readonly phase: GamePhase;
  readonly timestamp: string;
}

export interface PrivateHandEvent {
  readonly type: "hand_updated";
  readonly roomId: string;
  readonly userId: string;
  readonly roundNumber: number;
  readonly version: number;
  readonly hand: readonly Card[];
}

export type RealtimeConnectionStatus =
  | "connecting"
  | "connected"
  | "reconnecting"
  | "disconnected";

export interface PresencePlayerState {
  readonly userId: string;
  readonly onlineAt: string;
}

export function getPublicRoomChannelName(roomId: string): string {
  return `room:${roomId}:public`;
}

export function getPrivateHandChannelName(roomId: string, userId: string): string {
  return `room:${roomId}:hand:${userId}`;
}
