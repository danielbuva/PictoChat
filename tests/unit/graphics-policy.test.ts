import { describe, expect, it } from "vitest";
import { frameGovernor, initialQuality, PROFILES, readPreferences } from "../../client/src/graphics/policy";
import { applyGpuTier, saveGraphics, useGraphics } from "../../client/src/graphics/store";
import { isSoftwareRenderer } from "../../client/src/graphics/renderer";

describe("graphics policy", () => {
  it("recognizes named software rasterizers without classifying masked or hardware renderers", () => {
    for (const name of [
      "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (LLVM 10.0.0) (0x0000C0DE)), SwiftShader driver)",
      "llvmpipe (LLVM 15.0, 256 bits)", "softpipe", "Mesa lavapipe",
      "ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11)", "Microsoft WARP",
    ]) expect(isSoftwareRenderer(name), name).toBe(true);
    for (const name of ["", "WebKit WebGL", "ANGLE", "Google Inc.", "AMD Radeon Software",
      "ANGLE (Apple, ANGLE Metal Renderer: Apple M2 Pro, Unspecified Version)",
    ]) expect(isSoftwareRenderer(name), name).toBe(false);
  });
  it("keeps manual presets and explicit advanced overrides on a software adapter", () => {
    const initial = useGraphics.getState();
    try {
      for (const preset of ["high", "medium"] as const) {
        saveGraphics({ preset, overrides: {} });
        applyGpuTier(0);
        expect(useGraphics.getState().effective).toEqual(PROFILES[preset]);
      }
      saveGraphics({ preset: "auto", overrides: { detail: "final", dpr: 1.5 } });
      expect(useGraphics.getState().effective).toEqual({ ...PROFILES.low, detail: "final", dpr: 1.5 });
    } finally {
      useGraphics.setState(initial);
    }
  });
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
