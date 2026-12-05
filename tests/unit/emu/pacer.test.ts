import { describe, expect, it } from "vitest";
import { Pacer } from "../../../client/src/emu/pacer";

const FRAME = 1000 / 59.8261;

describe("Pacer", () => {
  it("runs one frame immediately, then one per DS frame period", () => {
    const p = new Pacer(1);
    p.reset(0);
    expect(p.decide(0).run).toBe(1);
    expect(p.decide(FRAME * 0.5).run).toBe(0);
    expect(p.decide(FRAME + 0.01).run).toBe(1);
    expect(p.decide(FRAME * 2 + 0.01).run).toBe(1);
  });

  it("averages exactly 59.8261 frames per second over time", () => {
    const p = new Pacer(1);
    p.reset(0);
    let frames = 0;
    for (let t = 0; t <= 10_000; t += 4) frames += p.decide(t).run;
    expect(frames).toBe(Math.floor(10_000 / FRAME) + 1);
  });

  it("catches up a little after a stall, then drops the rest instead of fast-forwarding", () => {
    const p = new Pacer(1, 3);
    p.reset(0);
    p.decide(0);
    const d = p.decide(FRAME * 10 + 1); // 10 frames late
    expect(d.run).toBe(3);
    expect(d.dropped).toBe(7);
    expect(p.decide(FRAME * 10 + 2).run).toBe(0);
    expect(p.decide(FRAME * 11 + 1).run).toBe(1);
  });

  it("reports when the next frame is due", () => {
    const p = new Pacer(1);
    p.reset(0);
    const d = p.decide(1);
    expect(d.waitMs).toBeCloseTo(FRAME - 1, 5);
  });

  it("speed 0 means unthrottled: always run", () => {
    const p = new Pacer(0);
    expect(p.decide(0)).toEqual({ run: 1, dropped: 0, waitMs: 0 });
    expect(p.decide(0)).toEqual({ run: 1, dropped: 0, waitMs: 0 });
  });

  it("speed 2 doubles the rate", () => {
    const p = new Pacer(2);
    p.reset(0);
    let frames = 0;
    for (let t = 0; t <= 1000; t += 1) frames += p.decide(t).run;
    expect(frames).toBe(Math.floor(1000 / (FRAME / 2)) + 1);
  });

  it("a lead starts frames early without changing the long-run rate", () => {
    const p = new Pacer(1, 3, 59.8261, 8);
    p.reset(0);
    p.decide(0);
    expect(p.decide(FRAME - 7).run).toBe(1); // 7 ms early is within the lead
    expect(p.msUntilNext(FRAME - 7)).toBeCloseTo(FRAME - 1, 5);
    let frames = 2;
    for (let t = FRAME; t <= 10_000; t += 4) frames += p.decide(t).run;
    expect(Math.abs(frames - Math.floor((10_000 + 8) / FRAME) - 1)).toBeLessThanOrEqual(1);
  });
});
