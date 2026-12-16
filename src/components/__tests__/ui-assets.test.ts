import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { RANKS, SUITS } from "@/engine";
import {
  CARD_ASPECT_RATIO,
  CARD_BACK_IMAGE_SRC,
  getCardImageSrc,
} from "../playing-cards/card-assets";
import { getTeamTheme } from "@/lib/ui/team-colors";

describe("UI Assets & Helpers (Phase 4)", () => {
  it("maps every standard 52-card rank and suit to an existing PNG asset in public/assets/cards", () => {
    const publicDir = path.resolve(process.cwd(), "public");
    for (const suit of SUITS) {
      for (const rank of RANKS) {
        const src = getCardImageSrc({ suit, rank });
        const fullPath = path.join(publicDir, src);
        expect(fs.existsSync(fullPath)).toBe(true);
      }
    }
    expect(fs.existsSync(path.join(publicDir, CARD_BACK_IMAGE_SRC))).toBe(true);
    expect(
      fs.existsSync(path.join(publicDir, "/assets/backgrounds/felt-green1.png"))
    ).toBe(true);
    expect(CARD_ASPECT_RATIO).toBeCloseTo(254 / 354, 4);
  });

  it("provides distinct visual themes for up to 5 teams", () => {
    const badges = new Set<string>();
    for (let i = 0; i < 5; i++) {
      badges.add(getTeamTheme(i).dot);
    }
    expect(badges.size).toBe(5);
  });
});
