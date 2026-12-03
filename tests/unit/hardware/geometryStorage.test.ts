import { describe, expect, it } from "vitest";
import { geometryDownloadDeadline } from "../../../client/src/hardware/models/geometryStorage";

describe("geometry download deadline", () => {
  it("keeps the usual grace until the transfer has a usable rate estimate", () => {
    expect(geometryDownloadDeadline(100, 160, 170, Infinity, 240)).toBe(208);
  });

  it("spends unused storage time when downloading is cheaper than building", () => {
    expect(geometryDownloadDeadline(100, 160, 170, 80, 120)).toBe(280);
    expect(geometryDownloadDeadline(100, 160, 170, 100, 30)).toBe(170);
  });

  it("preserves the original worst case for early and late imports", () => {
    expect(geometryDownloadDeadline(100, 160, 170, 100, 1000)).toBe(298);
    expect(geometryDownloadDeadline(100, 400, 410, 20, 1000)).toBe(448);
  });

  it("uses the usual grace near the deadline and falls back immediately for a clearly slow transfer", () => {
    expect(geometryDownloadDeadline(100, 160, 190, 115, 1000)).toBe(208);
    expect(geometryDownloadDeadline(100, 160, 230, 180, 1000)).toBe(230);
  });
});
