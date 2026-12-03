import { describe, expect, it } from "vitest";
import { frameGovernor, initialQuality, readPreferences } from "../../client/src/graphics/policy";

describe("graphics policy", () => {
  it("preserves only supported local settings", () => {
    expect(readPreferences(null)).toEqual({ preset: "auto", overrides: {} });
    expect(readPreferences({ preset: "ultra", overrides: { antialias: false, dpr: 500, foo: 1, detail: "low" } }))
      .toEqual({ preset: "auto", overrides: { antialias: false, detail: "low" } });
  });
  it("uses the lowest device constraint", () => {
    expect(initialQuality({})).toBe("high");
    expect(initialQuality({deviceMemory: 4}, 3)).toBe("medium");
    expect(initialQuality({deviceMemory: 8}, 1)).toBe("low");
    expect(initialQuality({connection: {saveData: true}}, 3)).toBe("low");
  });
  it("requires sustained load and cooldown before a reversal", () => {
    const sample = frameGovernor();
    let now = 0;
    let quality: ReturnType<typeof initialQuality> = "high";
    const run = (dt: number, count: number) => {
      for (let i = 0; i < count; i++) quality = sample(now += dt, dt, quality, "high");
    };
    run(40, 100);
    expect(quality).toBe("high");
    run(1000, 1);
    run(40, 150);
    expect(quality).toBe("medium");
    run(16, 1500);
    expect(quality).toBe("medium");
    run(16, 500);
    expect(quality).toBe("high");
  });
});
