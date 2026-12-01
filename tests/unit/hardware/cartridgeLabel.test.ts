import { describe, expect, it } from "vitest";
import { fitLabel } from "../../../client/src/hardware/cartridge/labelLayout";
import { FONT_HEIGHT, measure } from "../../../client/src/screens/font";

describe("cartridge label layout", () => {
  it("picks the largest scale that fits in the label box", () => {
    const title = "Orbit";
    const width = measure(title) * 2;
    expect(fitLabel(title, width, FONT_HEIGHT * 3, 1)).toEqual({ lines: [title], scale: 2 });
  });

  it("wraps on word boundaries and normalizes whitespace", () => {
    const words = ["Pixel", "Puzzle"];
    const width = Math.max(...words.map((word) => measure(word))) * 3;
    expect(fitLabel("  Pixel\n\tPuzzle  ", width, FONT_HEIGHT * 6, 2)).toEqual({ lines: words, scale: 3 });
  });

  it("fits an unbroken Unicode label inside the minimum scale and line bounds", () => {
    const width = 34;
    const layout = fitLabel("かきくけこ".repeat(12), width, FONT_HEIGHT * 2, 3);
    expect(layout.scale).toBe(1);
    expect(layout.lines).toHaveLength(2);
    for (const line of layout.lines) expect(measure(line)).toBeLessThanOrEqual(width);
    expect(layout.lines[1].endsWith("...")).toBe(true);
  });

  it("leaves blank labels and boxes shorter than a glyph line empty", () => {
    expect(fitLabel("\n ", 120, FONT_HEIGHT * 3, 2).lines).toEqual([]);
    expect(fitLabel("Orbit", 120, FONT_HEIGHT - 1, 2).lines).toEqual([]);
  });
});
