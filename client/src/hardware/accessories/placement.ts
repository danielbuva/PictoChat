import type { StickerId } from "./catalog";

/** Coordinates on the closed outer lid with its hinge at the top, rotation relative to the artwork, and size multiplier. */
export interface StickerTransform {
  x: number;
  y: number;
  rotation: number;
  scale: number;
}
export type StickerPlacement = Partial<Record<StickerId, StickerTransform>>;

function between(value: unknown, low: number, high: number) {
  return typeof value === "number" && value >= low && value <= high;
}

function validTransform(value: unknown): value is StickerTransform {
  if (!value || typeof value !== "object" || Object.keys(value).length !== 4) return false;
  const { x, y, rotation, scale } = value as StickerTransform;
  return between(x, 0, 1) && between(y, 0, 1) && between(rotation, -180, 180) && between(scale, 0.5, 2);
}

/** Keep only complete, bounded transforms belonging to stickers on this console. */
export function savedPlacement(value: unknown, ids: readonly StickerId[]): StickerPlacement {
  const clean: StickerPlacement = {};
  if (!value || typeof value !== "object") return clean;
  for (const id of ids) {
    const entry = (value as StickerPlacement)[id];
    if (validTransform(entry)) clean[id] = entry;
  }
  return clean;
}
