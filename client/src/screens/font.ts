/**
 * Pixel text for the virtual screens.
 *
 * INTERIM IMPLEMENTATION: rasterizes a system font into a 1-bit glyph cache by
 * thresholding alpha. The public API (glyph / measure / drawText) is the
 * contract; a hand-authored bitmap font can replace the internals without
 * touching callers.
 */
export interface Glyph {
  w: number;
  h: number;
  /** 1 = ink */
  bits: Uint8Array;
  advance: number;
}

export const FONT_HEIGHT = 12;
const BASELINE = 10;
const cache = new Map<string, Glyph>();
let scratch: CanvasRenderingContext2D | null = null;

export function glyph(ch: string): Glyph {
  let g = cache.get(ch);
  if (g) return g;
  if (!scratch) {
    const c = document.createElement("canvas");
    c.width = 32;
    c.height = 32;
    scratch = c.getContext("2d", { willReadFrequently: true })!;
  }
  const ctx = scratch;
  ctx.clearRect(0, 0, 32, 32);
  ctx.font = "10px 'Helvetica Neue', Arial, sans-serif";
  ctx.fillStyle = "#000";
  ctx.textBaseline = "alphabetic";
  const w = Math.max(1, Math.ceil(ctx.measureText(ch).width));
  ctx.fillText(ch, 0, BASELINE);
  const data = ctx.getImageData(0, 0, w, FONT_HEIGHT).data;
  const bits = new Uint8Array(w * FONT_HEIGHT);
  for (let i = 0; i < bits.length; i++) bits[i] = data[i * 4 + 3] > 110 ? 1 : 0;
  g = { w, h: FONT_HEIGHT, bits, advance: ch === " " ? 4 : w + 1 };
  cache.set(ch, g);
  return g;
}

export function measure(text: string): number {
  let w = 0;
  for (const ch of text) w += glyph(ch).advance;
  return w;
}

/** Draw crisp 1-bit text at integer logical pixel positions; y is the top of the line box. */
export function drawText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color = "#000") {
  ctx.fillStyle = color;
  let cx = Math.round(x);
  const cy = Math.round(y);
  for (const ch of text) {
    const g = glyph(ch);
    for (let gy = 0; gy < g.h; gy++)
      for (let gx = 0; gx < g.w; gx++) if (g.bits[gy * g.w + gx]) ctx.fillRect(cx + gx, cy + gy, 1, 1);
    cx += g.advance;
  }
  return cx;
}
