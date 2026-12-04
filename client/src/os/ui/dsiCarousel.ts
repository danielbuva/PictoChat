import { SCREEN_W } from "@dualscreen/shared";
import { inRect, type Rect } from "./nav";

export const SLOT_COUNT = 20;
export const SLOT_STEP = 60;
export const LAST_OFFSET = (SLOT_COUNT - 1) * SLOT_STEP;
export const ICON_SIZE = 44;
export const ROW: Rect = { x: 0, y: 88, w: SCREEN_W, h: 68 };
export const STRIP: Rect = { x: 18, y: 13, w: 220, h: 24 };

export function clampOffset(offset: number) {
  return Math.max(0, Math.min(LAST_OFFSET, offset));
}

export function selectedSlot(offset: number) {
  return Math.round(clampOffset(offset) / SLOT_STEP);
}

export function slotRect(index: number, offset: number): Rect {
  return {
    x: Math.round((SCREEN_W - ICON_SIZE) / 2 + index * SLOT_STEP - offset),
    y: ROW.y + 8,
    w: ICON_SIZE,
    h: ICON_SIZE,
  };
}

export function hitSlot(offset: number, x: number, y: number) {
  if (!inRect(ROW, x, y)) return null;
  const index = selectedSlot(offset + x - SCREEN_W / 2);
  return inRect(slotRect(index, offset), x, y) ? index : null;
}

export function stripOffset(x: number) {
  const cell = STRIP.w / SLOT_COUNT;
  return clampOffset(((x - STRIP.x) / cell - 0.5) * SLOT_STEP);
}

/** Project a short flick, then snap to the closest center. Velocity is in px/s. */
export function releaseSlot(offset: number, velocity: number) {
  const projection = Math.max(-2 * SLOT_STEP, Math.min(2 * SLOT_STEP, velocity * 0.11));
  return selectedSlot(offset + projection);
}

export function easeOffset(offset: number, target: number, dt: number) {
  const remaining = target - offset;
  const next = target - remaining * Math.exp(-20 * dt);
  return Math.abs(target - next) < 0.5 ? target : next;
}
