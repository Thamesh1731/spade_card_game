import crypto from "node:crypto";
import type { RngFn } from "@/engine";

/**
 * Cryptographically secure server RNG in [0, 1).
 */
export const serverRng: RngFn = () => {
  return crypto.randomInt(0, 0x100000000) / 0x100000000;
};

const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/**
 * Generates a 6-character uppercase room code without ambiguous characters (0/O, 1/I).
 */
export function generateRoomCode(): string {
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += ROOM_CODE_ALPHABET[crypto.randomInt(0, ROOM_CODE_ALPHABET.length)];
  }
  return code;
}
