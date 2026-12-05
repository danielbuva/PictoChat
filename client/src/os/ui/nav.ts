/** Pure D-pad focus navigation over rectangles (shared by menu and settings). */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type Dir = "UP" | "DOWN" | "LEFT" | "RIGHT";

export const inRect = (r: Rect, x: number, y: number) => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;

/**
 * Index of the rect nearest to `from` in direction `dir`, or `from` if none.
 * Overlapping on the cross axis is strongly preferred, like a grid.
 */
export function spatialNext(rects: readonly Rect[], from: number, dir: Dir): number {
  const a = rects[from];
  if (!a) return rects.length ? 0 : -1;
  const acx = a.x + a.w / 2;
  const acy = a.y + a.h / 2;
  let best = from;
  let bestScore = Infinity;
  rects.forEach((b, i) => {
    if (i === from) return;
    const bcx = b.x + b.w / 2;
    const bcy = b.y + b.h / 2;
    const horizontal = dir === "LEFT" || dir === "RIGHT";
    const primary = horizontal ? (dir === "RIGHT" ? bcx - acx : acx - bcx) : dir === "DOWN" ? bcy - acy : acy - bcy;
    if (primary <= 0.5) return;
    const overlap = horizontal
      ? Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
      : Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    const cross = horizontal ? Math.abs(bcy - acy) : Math.abs(bcx - acx);
    // Edge-to-edge gap, so the adjacent row wins over a far one that is better centred.
    const gap = Math.max(
      0,
      horizontal ? (dir === "RIGHT" ? b.x - (a.x + a.w) : a.x - (b.x + b.w)) : dir === "DOWN" ? b.y - (a.y + a.h) : a.y - (b.y + b.h),
    );
    const score = gap + cross * 0.25 + (overlap > 0 ? 0 : 1000 + cross);
    if (score < bestScore) {
      bestScore = score;
      best = i;
    }
  });
  return best;
}

export const SEARCH_CANCEL = { x: 6, y: 166, w: 70, h: 22 };
