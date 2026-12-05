import { describe, expect, it } from "vitest";
import { COMPOSE_W, INK_BLACK, INK_RAINBOW_FIRST, createBitmap } from "@dualscreen/shared";
import { hasRainbowInk } from "../../client/src/apps/picturechat/PictureChatApp";

describe("rainbow receive sound selection", () => {
  it("only treats rainbow-pen ink as a rainbow message", () => {
    const b = createBitmap(COMPOSE_W, 16);
    expect(hasRainbowInk(b)).toBe(false);
    b.px[10] = INK_BLACK;
    expect(hasRainbowInk(b)).toBe(false);
    b.px[11] = INK_RAINBOW_FIRST;
    expect(hasRainbowInk(b)).toBe(true);
  });
});
