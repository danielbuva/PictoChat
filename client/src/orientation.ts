import { SCREEN_H, SCREEN_W } from "@dualscreen/shared";

export type Orientation = "normal" | "book-right" | "book-left";

/** Positive yaw brings the base (+Z) to the player's right (+X). */
export function consoleYaw(orientation: Orientation) {
  if (orientation === "book-right") return Math.PI / 2;
  if (orientation === "book-left") return -Math.PI / 2;
  return 0;
}

/** Map fractions of the displayed LCD rectangle back to the unrotated pixel space. */
export function mapFlatTouch(u: number, v: number, orientation: Orientation) {
  if (orientation === "book-right") return { x: (1 - v) * SCREEN_W, y: u * SCREEN_H };
  if (orientation === "book-left") return { x: v * SCREEN_W, y: (1 - u) * SCREEN_H };
  return { x: u * SCREEN_W, y: v * SCREEN_H };
}
