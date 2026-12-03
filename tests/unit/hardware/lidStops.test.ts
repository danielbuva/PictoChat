import { describe, expect, it } from "vitest";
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
