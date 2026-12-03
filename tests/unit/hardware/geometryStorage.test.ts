import { describe, expect, it } from "vitest";
import { geometryDownloadDeadline, shouldBuildSwitchGeometry } from "../../../client/src/hardware/models/geometryStorage";

describe("geometry download deadline", () => {
  it("uses a conservative transfer estimate before the first rate sample", () => {
    const remaining = 32 * 1024 * 300;
    expect(geometryDownloadDeadline(100, 100, remaining, 200)).toBe(100);
    expect(geometryDownloadDeadline(100, 100, remaining, 600)).toBe(360);
  });

  it("keeps a measured transfer on a slow CPU when the same transfer loses to a fast CPU", () => {
    const sample = { at: 250, bytesPerMs: 10.24 };
    const remaining = 4 * 1024;
    expect(geometryDownloadDeadline(220, 250, remaining, 200, sample)).toBe(250);
    expect(geometryDownloadDeadline(220, 250, remaining, 1000, sample)).toBe(850);
  });

  it("falls back as a stalled transfer drops below the rate needed to beat building", () => {
    const sample = { at: 210, bytesPerMs: 5.12 };
    expect(geometryDownloadDeadline(200, 210, 2 * 1024, 500, sample)).toBe(310);
    expect(geometryDownloadDeadline(200, 320, 2 * 1024, 500, sample)).toBe(320);
  });

  it("caps a stalled startup at 2.5 seconds after imports even with a large build saving", () => {
    expect(geometryDownloadDeadline(400, 400, 16384, 8000)).toBe(2900);
    const sample = { at: 500, bytesPerMs: 20 };
    expect(geometryDownloadDeadline(400, 2800, 1024, 8000, sample)).toBe(2900);
    expect(geometryDownloadDeadline(400, 2910, 1024, 8000, sample)).toBe(2900);
  });
});


describe("switch geometry race", () => {
  it("gives a new transfer a short head start", () => {
    expect(shouldBuildSwitchGeometry(170, 100, 600_000, 180)).toBe(false);
    expect(shouldBuildSwitchGeometry(190, 100, 600_000, 180)).toBe(true);
  });

  it("starts building on a slow or stalled transfer, and lets a fast one finish", () => {
    expect(shouldBuildSwitchGeometry(150, 100, 600_000, 180, { at: 150, bytesPerMs: 1000 })).toBe(true);
    expect(shouldBuildSwitchGeometry(150, 100, 600_000, 180, { at: 150, bytesPerMs: 10000 })).toBe(false);
    expect(shouldBuildSwitchGeometry(280, 100, 600_000, 180, { at: 150, bytesPerMs: 10000 })).toBe(true);
  });
});
