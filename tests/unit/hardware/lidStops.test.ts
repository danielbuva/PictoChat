import { describe, expect, it, vi } from "vitest";
import { createLidContacts, lidOpenStops } from "../../../client/src/hardware/lidFeedback";
import { DS_DIMENSIONS, DSI_DIMENSIONS, DSI_XL_DIMENSIONS, releasedLidAngle } from "../../../client/src/hardware/models/dimensions";

describe("open lid drag release, in degrees from closed", () => {
  it("holds the DSi XL tabletop and handheld positions on either side of their midpoint", () => {
    for (const [release, stop] of [[119, 120], [137, 120], [138, 155], [155, 155], [180, 155]]) {
      expect(releasedLidAngle(DSI_XL_DIMENSIONS, release / 180)).toBe(stop);
    }
  });
  it("only holds the handheld position on DSi", () => {
    for (const release of [120, 155, 180]) expect(releasedLidAngle(DSI_DIMENSIONS, release / 180)).toBe(155);
  });
  it("preserves the original DS display poses while its physical stops await measurement", () => {
    expect(releasedLidAngle(DS_DIMENSIONS, 150 / 180)).toBe(150);
    expect(releasedLidAngle(DS_DIMENSIONS, 1)).toBe(180);
  });
});

describe("hinge contacts", () => {
  it("reports each opening detent as the dragged hinge reaches it", () => {
    const play = vi.fn();
    const sample = createLidContacts(lidOpenStops(DSI_XL_DIMENSIONS), play);
    sample(0, 0.4, { speed: 2 });
    expect(play).not.toHaveBeenCalled();
    sample(0.4, 0.7, { speed: 3 });
    sample(0.7, 0.87, { speed: 1 });
    sample(0.87, 0.85, { speed: 0.5 });
    sample(0.85, 0.87, { speed: 0.5 });
    sample(0.87, 1, { speed: 0.5 });
    expect(play.mock.calls).toEqual([[true, 3], [true, 1], [true, 0.5]]);
  });

  it("debounces a held stop, its release, and small reversals near it", () => {
    const play = vi.fn();
    const sample = createLidContacts(lidOpenStops(), play);
    sample(0.3, 0, { speed: 2 });
    sample(0, 0, { speed: 0 });
    sample(0, 0.01, { speed: 0.2 });
    sample(0.01, 0, { speed: 0.2, stop: 0 });
    expect(play.mock.calls).toEqual([[false, 2]]);
    sample(0, 0.1, { speed: 0.3 });
    sample(0.1, 0, { speed: 0.5 });
    expect(play.mock.calls).toEqual([[false, 2], [false, 0.5]]);
  });

  it("ignores closing past open detents and silent moves, and accepts a spring contact between frames", () => {
    const play = vi.fn();
    const sample = createLidContacts(lidOpenStops(DSI_DIMENSIONS), play);
    sample(1, 0.7, { speed: 1 });
    sample(0.7, 0);
    expect(play).not.toHaveBeenCalled();
    sample(0, 0.87, { speed: 0.8, stop: 155 / 180 });
    expect(play.mock.calls).toEqual([[true, 0.8]]);
  });
});
