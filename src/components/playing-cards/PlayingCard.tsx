"use client";

import type { Card } from "@/engine";
import { CARD_BACK_IMAGE_SRC, getCardImageSrc } from "./card-assets";

interface PlayingCardProps {
  readonly card?: Card;
  readonly faceDown?: boolean;
  readonly selected?: boolean;
  readonly disabled?: boolean;
  readonly size?: "xs" | "sm" | "md" | "lg";
  readonly onClick?: () => void;
  readonly className?: string;
}

const SIZE_CLASSES: Readonly<Record<NonNullable<PlayingCardProps["size"]>, string>> = {
  xs: "w-7 sm:w-8",
  sm: "w-11 sm:w-13",
  md: "w-14 sm:w-16 lg:w-20",
  lg: "w-16 sm:w-20 lg:w-24",
};

export function PlayingCard({
  card,
  faceDown = false,
  selected = false,
  disabled = false,
  size = "md",
  onClick,
  className = "",
}: PlayingCardProps) {
  const src =
    faceDown || !card ? CARD_BACK_IMAGE_SRC : getCardImageSrc(card);
  const alt =
    faceDown || !card
      ? "Playing card back"
      : `${card.rank} of ${card.suit}`;

  const interactive = Boolean(onClick) && !disabled;

  return (
    <button
      type="button"
      disabled={!interactive}
      onClick={onClick}
      aria-pressed={selected}
      aria-label={alt}
      className={`animate-card-in relative shrink-0 overflow-hidden rounded-lg border transition-transform duration-150 aspect-[254/354] ${
        SIZE_CLASSES[size]
      } ${
        selected
          ? "-translate-y-3 border-amber-400 shadow-[0_8px_22px_rgba(251,191,36,0.45)] ring-2 ring-amber-400"
          : interactive
            ? "border-white/25 shadow-md hover:-translate-y-1.5 hover:border-amber-300/70"
            : "border-white/15 shadow-sm"
      } ${disabled && !faceDown ? "opacity-60 grayscale-[25%]" : ""} ${className}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={alt}
        draggable={false}
        className="h-full w-full select-none object-cover"
      />
    </button>
  );
}
