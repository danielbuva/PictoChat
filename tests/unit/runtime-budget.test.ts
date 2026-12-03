import { describe, expect, it } from "vitest";
import { compareRuntime, readRuntimePolicy } from "../../scripts/runtime-budget.mjs";

const policy = readRuntimePolicy({ revision: "a".repeat(40), exceptions: {} });
const sample = () => ({
  cold: { fcpMs: 500, firstConsoleMs: 700, finalModelMs: 2000 },
  warm: { fcpMs: 150, firstConsoleMs: 300, finalModelMs: 700 },
  modelSwitch: { firstVisualMs: 400, finalMs: 600 },
  memory: { jsHeapBytes: 6400000, backingStorageBytes: 3200000, geometryBytes: 4000000 },
  frames: { idleP95Ms: 17, drawingP95Ms: 34, gameplayP95Ms: 50 },
  core: { unthrottledFps: 100 },
});

describe("paired runtime budget", () => {
  it("uses the worse direction for milliseconds and emulator throughput", () => {
    const reference = sample();
    const candidate = sample();
    candidate.cold.finalModelMs = 2101;
    candidate.frames.gameplayP95Ms = 51;
    candidate.core.unthrottledFps = 94;
    const exceeded = compareRuntime([{ reference, candidate }], policy).filter((metric) => metric.exceeded);
    expect(exceeded.map(({ name }) => name)).toEqual(["cold.finalModelMs", "core.unthrottledFps"]);
    expect(exceeded[1].regressionPercent).toBe(6);
  });

  it("passes at five percent and uses paired changes from the same machine conditions", () => {
    const pairs = [500, 800, 1200].map((ms) => ({
      reference: { ...sample(), cold: { ...sample().cold, finalModelMs: ms } },
      candidate: { ...sample(), cold: { ...sample().cold, finalModelMs: ms * 1.05 } },
    }));
    expect(compareRuntime(pairs, policy).filter(({ exceeded }) => exceeded)).toEqual([]);
  });

  it("reports mixed measurements separately from consistent paired regressions", () => {
    const pairs = [7, 8, 7, 10, 4, 0].map((percent) => ({
      reference: sample(),
      candidate: { ...sample(), frames: { ...sample().frames, gameplayP95Ms: 50 * (1 + percent / 100) } },
    }));
    const metric = (observations: typeof pairs) => compareRuntime(observations, policy).find(({ name }) => name === "frames.gameplayP95Ms");
    expect(metric(pairs)).toMatchObject({ result: "inconclusive", exceeded: true, pairsOverLimit: 4 });
    expect(metric(pairs.map(() => pairs[0]))).toMatchObject({ result: "regression", exceeded: true, probability: 1 / 64 });
  });

  it("cannot pass a missing metric or an exception without measurement evidence", () => {
    const candidate = sample();
    candidate.core.unthrottledFps = NaN;
    expect(() => compareRuntime([{ reference: sample(), candidate }], policy)).toThrow(/core\.unthrottledFps/);
    expect(() => readRuntimePolicy({ ...policy, exceptions: { "core.unthrottledFps": { maxRegressionPercent: 7, reason: "cost" } } }))
      .toThrow(/measurement reference/);

    const exception = { maxRegressionPercent: 7, reason: "workload-specific cost", evidence: "docs/PERFORMANCE.md#runtime" };
    const approved = readRuntimePolicy({ ...policy, exceptions: { "core.unthrottledFps": exception } });
    candidate.core.unthrottledFps = 94;
    expect(compareRuntime([{ reference: sample(), candidate }], approved).find(({ name }) => name === "core.unthrottledFps"))
      .toMatchObject({ exceeded: false, regressionPercent: 6, exception });
  });
});
