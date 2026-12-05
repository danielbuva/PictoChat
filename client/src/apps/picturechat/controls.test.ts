import { COMPOSE_W, INK_RAINBOW_FIRST } from "@dualscreen/shared";
import { expect, it } from "vitest";
import { duration } from "../../motion/tokens";
import { drawText, glyph } from "../../screens/font";
import { Composer } from "./composer";
import { K_BACK, K_ENTER, K_SPACE, drawDraggedGlyph, drawKeys, physicalKey } from "./keyboard";
import { KB } from "./layout";
import { PAL } from "./ui";

it("maps physical input to slots on the current chat keyboard", () => {
  expect(physicalKey("roman", false, "q")).toMatchObject({ key: "q", row: 1 });
  expect(physicalKey("roman", true, "q")).toMatchObject({ key: "Q", row: 1 });
  expect(physicalKey("roman", true, "1")?.key).toBe("!");
  expect(physicalKey("accent", false, "Á")?.key).toBe("Á");
  expect(physicalKey("kana", true, "ア")?.key).toBe("ア");
  expect(physicalKey("symbol", false, "#")?.key).toBe("#");
  expect(physicalKey("emoji", false, "☺")?.key).toBe("☺");
  expect(physicalKey("symbol", false, "q")).toBeUndefined();
  expect(physicalKey("emoji", false, "🦊")).toBeUndefined();
  expect(physicalKey("roman", false, K_ENTER)).toBeUndefined();
  expect(physicalKey("kana", false, "\b")?.key).toBe(K_BACK);
  expect(physicalKey("symbol", false, "\n")?.key).toBe(K_ENTER);
  expect(physicalKey("emoji", false, " ")?.key).toBe(K_SPACE);
});

it("paints only the dragged glyph and returns it to the fixed, empty key", () => {
  const key = physicalKey("roman", false, "q")!;
  const drag = { key, x: 120, y: 50, out: true };
  const paints: [string, number, number, number, number][] = [];
  const ctx = {
    fillStyle: "",
    fillRect(x: number, y: number, w: number, h: number) {
      paints.push([String(this.fillStyle), x, y, w, h]);
    },
  } as CanvasRenderingContext2D;
  const state = { shift: false, caps: false, katakana: false, cursor: null, down: new Map(), drag, returning: null };

  drawKeys(ctx, [key], state);
  const heldKey = paints.splice(0);
  expect(heldKey).toContainEqual([PAL.tealDark, KB.x + key.x, KB.y + key.y + 2, 1, key.h - 4]);
  expect(heldKey.every(([color]) => color !== PAL.text)).toBe(true);

  const { w, h } = glyph(key.key);
  drawText(ctx, key.key, drag.x - w / 2, drag.y - h / 2, PAL.text);
  const glyphOnly = paints.splice(0);
  drawDraggedGlyph(ctx, drag, null, 0);
  expect(paints.splice(0)).toEqual(glyphOnly);

  const returning = { ...drag, start: 0 };
  drawKeys(ctx, [key], { ...state, drag: null, returning });
  expect(paints.splice(0)).toEqual(heldKey);
  drawDraggedGlyph(ctx, null, returning, duration.quick / 2);
  expect(paints).toHaveLength(glyphOnly.length);
  expect(paints.every(([color, , y]) => color === PAL.text && y > drag.y && y < KB.y + key.y + key.h)).toBe(true);

  paints.length = 0;
  drawKeys(ctx, [key], { ...state, drag: null });
  expect(paints.some(([color]) => color === PAL.text)).toBe(true);
});

it("colors the same rainbow stroke independently of pointer sample frequency", () => {
  const sparse = new Composer();
  const dense = new Composer();
  for (const c of [sparse, dense]) {
    c.rainbow = true;
    c.strokeStart(20, 20);
  }
  sparse.strokeMove(38, 20);
  for (let x = 21; x <= 38; x++) dense.strokeMove(x, 20);
  expect(sparse.bitmap.px).toEqual(dense.bitmap.px);
  const start = 20 * COMPOSE_W + 20;
  expect([...sparse.bitmap.px.slice(start, start + 8)]).toEqual([
    ...Array(4).fill(INK_RAINBOW_FIRST), ...Array(4).fill(INK_RAINBOW_FIRST + 1),
  ]);
});
