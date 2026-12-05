import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { expect, it } from "vitest";
import { packScreenFontSource } from "../../client/build/fontPacking";
import * as original from "../../client/src/screens/font";

const source = readFileSync(new URL("../../client/src/screens/font.ts", import.meta.url), "utf8");

function loadPackedFont(): typeof original {
  const packed = packScreenFontSource(source);
  assert.notEqual(packed, source);
  const { outputText } = ts.transpileModule(packed, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  new Function("exports", outputText)(exports);
  return exports as typeof original;
}

it("packs the editable pixel rows without changing any glyph, advance or fallback", () => {
  const packed = loadPackedFont();
  const bmp = Array.from({ length: 65_536 }, (_, code) => String.fromCharCode(code));
  const inputs = [...bmp, "か\u3099", "ハ\u309a", "は\u3099字", "①A", "", "𠮷", "🕹️", "💚"];
  for (const character of inputs) {
    assert.equal(packed.hasGlyph(character), original.hasGlyph(character), character);
    assert.deepEqual(packed.glyph(character), original.glyph(character), character);
  }
  for (const character of ["C", "L"]) {
    assert.deepEqual(packed.glyph(character, true), original.glyph(character, true), character);
  }
});

it("keeps the rendered pixel rectangles and text measurement unchanged", () => {
  const packed = loadPackedFont();
  const draw = (font: typeof original, compact: boolean) => {
    const text = "Clé ① Café 壁 がぱハ゜ 🔔";
    const fills: number[][] = [];
    const ctx = { fillStyle: "", fillRect(...rect: number[]) { fills.push(rect); } };
    const right = font.drawText(ctx as unknown as CanvasRenderingContext2D, text, 11.4, 13.7, "#9af", compact);
    return { fills, color: ctx.fillStyle, right, width: font.measure(text, compact) };
  };
  expect(draw(packed, false)).toEqual(draw(original, false));
  expect(draw(packed, true)).toEqual(draw(original, true));
});

it("rejects missing glyph tables and malformed pixel rows before packing", () => {
  expect(() => packScreenFontSource(source.replace("const DEFS:", "const OTHER:"))).toThrow(/DEFS glyph table/);
  expect(() => packScreenFontSource(source.replace('".###./#...#', '"!###./#...#'))).toThrow(/Invalid pixel rows for A/);
});
