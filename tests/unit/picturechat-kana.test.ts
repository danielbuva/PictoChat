import { describe, expect, it } from "vitest";
import { Composer } from "../../client/src/apps/picturechat/composer";
import {
  K_DAKUTEN,
  K_HANDAKUTEN,
  K_SMALL,
  KEYBOARD_MODES,
  KEYBOARDS,
  KB_W,
  SPECIAL_KEYS,
  convertKana,
  keyAt,
} from "../../client/src/apps/picturechat/keyboard";
import { FONT_HEIGHT, glyph, hasGlyph } from "../../client/src/screens/font";
import { SIDE_BTNS } from "../../client/src/apps/picturechat/layout";
import { label } from "../../client/src/apps/picturechat/ui";

describe("PictureChat kana keyboard", () => {
  it("places Japanese between International and Symbols", () => {
    expect(KEYBOARD_MODES).toEqual(["roman", "accent", "kana", "symbol", "emoji"]);
  });

  it.each([false, true])("covers the labels and output of every kana key (katakana=%s)", (katakana) => {
    for (const k of KEYBOARDS.kana.keys(katakana)) {
      expect(k.x + k.w).toBeLessThanOrEqual(KB_W);
      expect(keyAt("kana", k.x + k.w / 2, k.y + k.h / 2, katakana)).toEqual(k);
      for (const ch of k.label ?? k.key) {
        expect(hasGlyph(ch), ch).toBe(true);
        expect(glyph(ch).bits.some(Boolean), ch).toBe(true);
        expect(glyph(ch).h).toBe(FONT_HEIGHT);
      }
      if (SPECIAL_KEYS.has(k.key)) continue;
      const variants = new Set<string>();
      let ch = k.key;
      while (!variants.has(ch)) {
        expect(hasGlyph(ch), ch).toBe(true);
        expect(glyph(ch).advance).toBe(glyph(k.key).advance);
        variants.add(ch);
        ch = convertKana(ch);
      }
      expect(ch).toBe(k.key);
    }
  });

  it("switches or removes voiced, semi-voiced and small forms", () => {
    expect(convertKana("か", K_DAKUTEN)).toBe("が");
    expect(convertKana("バ", K_HANDAKUTEN)).toBe("パ");
    expect(convertKana("パ", K_HANDAKUTEN)).toBe("ハ");
    expect(convertKana("つ", K_SMALL)).toBe("っ");
    expect(convertKana("っ", K_DAKUTEN)).toBe("づ");
    expect(convertKana("ヅ", K_SMALL)).toBe("ッ");
    expect(convertKana("ん", K_DAKUTEN)).toBe("ん");
  });

  it("replaces a typed bitmap cell without advancing the cursor", () => {
    const composer = new Composer();
    const expected = new Composer();
    composer.type("か");
    composer.type("ハ");
    const x = composer.cursorX;
    expect(composer.convertLastKana((ch) => convertKana(ch, K_HANDAKUTEN))).toBe(true);

    expected.type("か");
    expected.type("パ");
    expect(composer.bitmap.px).toEqual(expected.bitmap.px);
    expect(composer.cursorX).toBe(x);

    composer.backspace();
    expected.backspace();
    expect(composer.bitmap.px).toEqual(expected.bitmap.px);
    composer.newline();
    expect(composer.convertLastKana(convertKana)).toBe(false);
  });
});

it("fits side-button text inside the frame and its shaded edge", () => {
  for (const { label: text, r: { x, y, w, h } } of SIDE_BTNS) {
    if (!text) continue;
    const runs: [number, number][] = [];
    const c = { fillRect(px: number, _py: number, width: number) { runs.push([px, px + width - 1]); } };
    label(c as CanvasRenderingContext2D, text, x, y, w, h, "up");
    expect(runs.length).toBeGreaterThan(0);
    expect(Math.min(...runs.map(([left]) => left))).toBeGreaterThanOrEqual(x + 2);
    expect(Math.max(...runs.map(([, right]) => right))).toBeLessThanOrEqual(x + w - 3);
  }
});
