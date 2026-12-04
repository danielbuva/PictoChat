import { afterEach, expect, it, vi } from "vitest";
import { observeRuntimeVariant, runtimeObservation } from "../../scripts/runtime-observation.mjs";
import { measureRuntime } from "../../scripts/runtime-profile.mjs";

afterEach(() => vi.useRealTimers());

it("fits ten pairs at the recent hosted cadence within the comparison deadline", async () => {
  vi.useFakeTimers({ toFake: ["performance", "setTimeout", "clearTimeout"] });
  const sampleMs = 123_000;
  const deadline = performance.now() + runtimeObservation.comparisonTimeoutMs;
  const measured = vi.fn(() => new Promise(resolve => setTimeout(resolve, sampleMs)));
  const run = async () => {
    for (let variant = 0; variant < 20; variant++) {
      await observeRuntimeVariant({ label: `Variant ${variant + 1}`, deadline, onProgress: vi.fn() }, measured);
    }
  };
  const report = expect(run()).resolves.toBeUndefined();
  await vi.advanceTimersByTimeAsync(20 * sampleMs);
  await report;
  expect(measured).toHaveBeenCalledTimes(20);
});

it("allows a stalled variant past 120 seconds and reports its last runtime phase at 180 seconds", async () => {
  vi.useFakeTimers({ toFake: ["performance", "setTimeout", "clearTimeout"] });
  const onProgress = vi.fn();
  const context = { addInitScript: vi.fn(), newPage: () => new Promise(() => {}) };
  const browser = { newContext: () => context };
  const label = "Runtime pair 1: candidate";
  const deadline = performance.now() + runtimeObservation.comparisonTimeoutMs;
  const observation = observeRuntimeVariant({ label, deadline, onProgress }, ({ progress }) =>
    measureRuntime(browser, "http://localhost", { cpu: 1, durationMs: 3000 }, progress));
  const settled = vi.fn();
  void observation.then(settled, settled);
  const failure = expect(observation).rejects.toThrow(`${label} did not complete within its measurement deadline (180000 ms)`);

  await vi.advanceTimersByTimeAsync(179_999);
  expect(settled).not.toHaveBeenCalled();
  expect(onProgress).toHaveBeenLastCalledWith("loading fresh console", 0);
  await vi.advanceTimersByTimeAsync(1);
  await failure;
});

it("uses the remaining comparison time and ignores phase updates from aborted work", async () => {
  vi.useFakeTimers({ toFake: ["performance", "setTimeout", "clearTimeout"] });
  const onProgress = vi.fn();
  const label = "Runtime pair 10: reference";
  const deadline = performance.now() + 4000;
  const observation = observeRuntimeVariant({ label, deadline, onProgress }, ({ progress, signal }) => {
    progress("starting production server");
    return new Promise((_, reject) => {
      signal.addEventListener("abort", () => {
        progress("late work after abort");
        reject(signal.reason);
      }, { once: true });
    });
  });
  const failure = expect(observation).rejects.toThrow("measurement deadline (4000 ms)");
  await vi.advanceTimersByTimeAsync(4000);
  await failure;
  expect(onProgress.mock.calls).toEqual([["starting production server", 0]]);
});

it("keeps the failing product phase when closing the browser context after an error", async () => {
  const error = new Error("console navigation failed");
  const context = { addInitScript: vi.fn(), newPage: vi.fn().mockRejectedValue(error), close: vi.fn() };
  const browser = { newContext: () => context };
  const progress = vi.fn();

  await expect(measureRuntime(browser, "http://localhost", { cpu: 1, durationMs: 3000 }, progress)).rejects.toBe(error);
  expect(context.close).toHaveBeenCalledOnce();
  expect(progress).toHaveBeenLastCalledWith("loading fresh console");
});
