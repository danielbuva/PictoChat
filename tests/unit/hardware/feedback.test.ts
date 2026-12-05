import { describe, expect, it, vi } from "vitest";
import { controlFeedback, hardwareFeedback, lidImpactResponse } from "../../../client/src/hardware/feedback";
import { playNotes } from "../../../client/src/os/sound";

vi.mock("../../../client/src/os/sound", () => ({ playNotes: vi.fn() }));

describe("lid impact audio", () => {
  it("increases amplitude and brightness with speed and caps both at a fast flick", () => {
    const soft = lidImpactResponse(0);
    const moderate = lidImpactResponse(1);
    const hard = lidImpactResponse(4);
    expect(soft.level).toBeGreaterThan(0);
    expect(moderate.level).toBeGreaterThan(soft.level);
    expect(hard.level).toBeGreaterThan(moderate.level);
    expect(moderate.brightness).toBeGreaterThan(soft.brightness);
    expect(hard.brightness).toBeGreaterThan(moderate.brightness);
    expect(lidImpactResponse(10)).toEqual(hard);
  });

  it("makes the same lid clack brighter and louder without shifting its shell resonance", () => {
    hardwareFeedback("lite", "lidClose", 0.1);
    const soft = vi.mocked(playNotes).mock.lastCall![0];
    hardwareFeedback("lite", "lidClose", 4);
    const hard = vi.mocked(playNotes).mock.lastCall![0];
    hardwareFeedback("lite", "lidOpen", 4);
    const detent = vi.mocked(playNotes).mock.lastCall![0];
    expect(hard[0][0]).toBeGreaterThan(soft[0][0]);
    expect(hard[0][4]).toBeGreaterThan(soft[0][4]!);
    expect(hard[1][0]).toBe(soft[1][0]);
    expect(detent[0][0]).toBeGreaterThan(hard[0][0]);
    expect(detent[0][1]).toBeLessThan(hard[0][1]);
  });
});

it("varies the rocker, face buttons, and other controls under the same model resonance", () => {
  const random = vi.spyOn(Math, "random").mockReturnValue(0.5);
  try {
    const controls = ["UP", "DOWN", "LEFT", "RIGHT", "A", "B", "X", "Y", "START", "SELECT", "L", "R",
      "power-button", "volume-up", "volume-down", "volume-slider"] as const;
    const frequencies = controls.map(control => {
      controlFeedback("lite", control, true);
      const press = vi.mocked(playNotes).mock.lastCall![0];
      controlFeedback("lite", control, false);
      expect(vi.mocked(playNotes).mock.lastCall![0]).not.toEqual(press);
      return press[0][0];
    });
    expect(new Set(frequencies).size).toBe(controls.length);

    random.mockReturnValue(0.9);
    controlFeedback("lite", "UP", true);
    expect(vi.mocked(playNotes).mock.lastCall![0][0][0]).toBeGreaterThan(frequencies[0]);
  } finally {
    random.mockRestore();
  }
});
