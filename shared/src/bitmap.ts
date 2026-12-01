import { COMPOSE_H, COMPOSE_LINE_H, COMPOSE_W, INK_RAINBOW_LAST } from "./constants";

/**
 * A composed message: one byte per pixel holding an ink index (0 = paper).
 * Width is always COMPOSE_W; height is a multiple of COMPOSE_LINE_H (trimmed
 * to the last line containing ink, minimum one line).
 */
export interface InkBitmap {
  w: number;
  h: number;
  px: Uint8Array;
}

export function createBitmap(w = COMPOSE_W, h = COMPOSE_H): InkBitmap {
  return { w, h, px: new Uint8Array(w * h) };
}

export function cloneBitmap(b: InkBitmap): InkBitmap {
  return { w: b.w, h: b.h, px: new Uint8Array(b.px) };
}

export function isEmpty(b: InkBitmap): boolean {
  for (let i = 0; i < b.px.length; i++) if (b.px[i]) return false;
  return true;
}

/** Trim to whole 16px lines, keeping at least one line. */
export function trimToLines(b: InkBitmap): InkBitmap {
  let lastRow = -1;
  for (let y = b.h - 1; y >= 0 && lastRow < 0; y--) {
    const row = y * b.w;
    for (let x = 0; x < b.w; x++) {
      if (b.px[row + x]) {
        lastRow = y;
        break;
      }
    }
  }
  const lines = Math.max(1, Math.ceil((lastRow + 1) / COMPOSE_LINE_H));
  const h = Math.min(b.h, lines * COMPOSE_LINE_H);
  return { w: b.w, h, px: b.px.slice(0, b.w * h) };
}

/**
 * Run-length encoding: pairs of (runLength 1..255, value). Drawings are
 * mostly paper, so this typically compresses 18 KB down to a few hundred bytes.
 */
export function rleEncode(px: Uint8Array): Uint8Array {
  const out: number[] = [];
  let i = 0;
  while (i < px.length) {
    const v = px[i];
    let run = 1;
    while (i + run < px.length && px[i + run] === v && run < 255) run++;
    out.push(run, v);
    i += run;
  }
  return Uint8Array.from(out);
}

/** Decode; returns null on malformed input or size mismatch. */
export function rleDecode(data: Uint8Array, expectedLength: number): Uint8Array | null {
  if (data.length % 2 !== 0) return null;
  const out = new Uint8Array(expectedLength);
  let o = 0;
  for (let i = 0; i < data.length; i += 2) {
    const run = data[i];
    const v = data[i + 1];
    if (run === 0 || v > INK_RAINBOW_LAST) return null;
    if (o + run > expectedLength) return null;
    out.fill(v, o, o + run);
    o += run;
  }
  return o === expectedLength ? out : null;
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

export function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const n = (a << 16) | (b << 8) | c;
    s += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
    s += i + 1 < bytes.length ? B64[(n >> 6) & 63] : "=";
    s += i + 2 < bytes.length ? B64[n & 63] : "=";
  }
  return s;
}

export function fromBase64(s: string): Uint8Array | null {
  if (s.length % 4 !== 0) return null;
  const lookup = (ch: string) => B64.indexOf(ch);
  let pad = 0;
  if (s.endsWith("==")) pad = 2;
  else if (s.endsWith("=")) pad = 1;
  const out = new Uint8Array((s.length / 4) * 3 - pad);
  let o = 0;
  for (let i = 0; i < s.length; i += 4) {
    const q = [0, 1, 2, 3].map((k) => (s[i + k] === "=" ? 0 : lookup(s[i + k])));
    if (q.some((v) => v < 0)) return null;
    const n = (q[0] << 18) | (q[1] << 12) | (q[2] << 6) | q[3];
    if (o < out.length) out[o++] = (n >> 16) & 255;
    if (o < out.length) out[o++] = (n >> 8) & 255;
    if (o < out.length) out[o++] = n & 255;
  }
  return out;
}

export function encodeBitmap(b: InkBitmap): string {
  return toBase64(rleEncode(b.px));
}

export function decodeBitmap(data: string, w: number, h: number): InkBitmap | null {
  const bytes = fromBase64(data);
  if (!bytes) return null;
  const px = rleDecode(bytes, w * h);
  return px ? { w, h, px } : null;
}
