import { describe, expect, it } from "vitest";
import {
  COMPOSE_H,
  COMPOSE_LINE_H,
  COMPOSE_W,
  INK_RAINBOW_LAST,
  createBitmap,
  decodeBitmap,
  encodeBitmap,
  fromBase64,
  rleDecode,
  rleEncode,
  toBase64,
  trimToLines,
} from "@dualscreen/shared";

/** Small deterministic PRNG so failures are reproducible. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("base64", () => {
  it("round-trips every length 0..64 and matches Node's encoder", () => {
    const r = rng(1);
    for (let n = 0; n <= 64; n++) {
      const bytes = Uint8Array.from({ length: n }, () => Math.floor(r() * 256));
      const s = toBase64(bytes);
      expect(s).toBe(Buffer.from(bytes).toString("base64"));
      expect(fromBase64(s)).toEqual(bytes);
    }
  });

  it.each([
    ["bad length", "QUJ"],
    ["char outside alphabet", "QU!D"],
    ["url-safe alphabet", "-_-_"],
    ["padding in the middle", "QQ==QUJD"],
    ["padding at position 1", "Q==="],
    ["all padding", "===="],
    ["= then data", "QU=D"],
    ["non-ascii", "QUJé"],
    ["whitespace", "QUJ D"],
    ["non-zero pad bits (1)", "QUJ="], // canonical is "QUI="
    ["non-zero pad bits (2)", "QR=="], // canonical is "QQ=="
  ])("rejects %s", (_, s) => {
    expect(fromBase64(s)).toBeNull();
  });

  it("accepts the empty string", () => {
    expect(fromBase64("")).toEqual(new Uint8Array(0));
  });
});

describe("RLE", () => {
  it("round-trips random bitmaps of every legal height", () => {
    const r = rng(2);
    for (let lines = 1; lines * COMPOSE_LINE_H <= COMPOSE_H; lines++) {
      const h = lines * COMPOSE_LINE_H;
      for (const density of [0, 0.01, 0.3, 1]) {
        const b = createBitmap(COMPOSE_W, h);
        for (let i = 0; i < b.px.length; i++) if (r() < density) b.px[i] = 1 + Math.floor(r() * INK_RAINBOW_LAST);
        const s = encodeBitmap(b);
        const back = decodeBitmap(s, COMPOSE_W, h);
        expect(back?.px).toEqual(b.px);
      }
    }
  });

  it("encodes long runs in 255-pixel chunks", () => {
    const px = new Uint8Array(600);
    expect([...rleEncode(px)]).toEqual([255, 0, 255, 0, 90, 0]);
  });

  it("worst case (alternating ink) still fits the frame limit", () => {
    const b = createBitmap();
    for (let i = 0; i < b.px.length; i++) b.px[i] = i % 2;
    const s = encodeBitmap(b);
    expect(s.length).toBeLessThan(64 * 1024);
    expect(decodeBitmap(s, COMPOSE_W, COMPOSE_H)?.px).toEqual(b.px);
  });

  it.each([
    ["odd length", [10]],
    ["zero run", [0, 1, 10, 0]],
    ["ink index out of palette", [10, INK_RAINBOW_LAST + 1]],
    ["ink index 255", [10, 255]],
    ["too short", [9, 0]],
    ["too long", [11, 0]],
    ["overflow mid-stream", [255, 0, 255, 0]],
  ])("rejects %s", (_, bytes) => {
    expect(rleDecode(Uint8Array.from(bytes), 10)).toBeNull();
  });

  it("never throws and only returns valid ink on random garbage (fuzz)", () => {
    const r = rng(3);
    for (let i = 0; i < 3000; i++) {
      const n = Math.floor(r() * 64);
      const bytes = Uint8Array.from({ length: n }, () => Math.floor(r() * 256));
      const expected = Math.floor(r() * 300);
      const out = rleDecode(bytes, expected);
      if (out) {
        expect(out.length).toBe(expected);
        for (const v of out) expect(v).toBeLessThanOrEqual(INK_RAINBOW_LAST);
      }
      // Random strings through the full decode path.
      const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=-_ !\u0000é";
      const s = Array.from({ length: Math.floor(r() * 40) }, () => chars[Math.floor(r() * chars.length)]).join("");
      expect(() => decodeBitmap(s, COMPOSE_W, COMPOSE_LINE_H)).not.toThrow();
    }
  });
});

describe("trimToLines", () => {
  it("keeps at least one line and trims to the last inked line", () => {
    const b = createBitmap();
    expect(trimToLines(b).h).toBe(COMPOSE_LINE_H);
    b.px[COMPOSE_W * (COMPOSE_LINE_H * 2 + 3)] = 1; // a pixel on line 3
    expect(trimToLines(b).h).toBe(COMPOSE_LINE_H * 3);
  });
});
