import { afterEach, expect, it, vi } from "vitest";
import { runtimeWorkload } from "../../scripts/runtime-profile.mjs";
import { frameSample } from "../../scripts/scene-benchmark.mjs";

type Frame = { now: number; render?: boolean; uploadBottom?: boolean };

function sampleFrames(draw: boolean, frames: Frame[], captureTrace = false) {
  let nextFrame: ((now: number) => void) | undefined;
  let uploadBottom = false;
  let now = 0;
  const scene = {};
  const bottom = { image: { dataset: { screen: "bottom" } }, onUpdate: vi.fn() };
  const originalRender = vi.fn((_scene: object) => {
    if (uploadBottom) bottom.onUpdate(bottom);
  });
  const gl = { render: originalRender, info: { autoReset: true, reset: vi.fn(), render: { calls: 3, triangles: 48 } } };
  const model = { traverse: (visit: (object: unknown) => void) => visit({ material: { map: bottom } }) };
  const system = { touch: vi.fn(), flushTouch: vi.fn() };
  vi.stubGlobal("window", { __scene: { gl, scene, model }, __dualscreen: { system } });
  vi.stubGlobal("performance", { now: () => now });
  vi.stubGlobal("requestAnimationFrame", (callback: (now: number) => void) => { nextFrame = callback; });

  const page = {
    evaluate<Args, Result>(run: (args: Args) => Promise<Result>, args: Args) {
      const result = run(args);
      for (const frame of frames) {
        if (!nextFrame) break;
        const tick = nextFrame;
        nextFrame = undefined;
        now = frame.now;
        uploadBottom = Boolean(frame.uploadBottom);
        if (frame.render) gl.render(scene);
        tick(frame.now);
      }
      expect(nextFrame).toBeUndefined();
      return result;
    },
  };
  return frameSample(page, draw, 3000, { ...runtimeWorkload, captureTrace });
}

afterEach(() => vi.unstubAllGlobals());

it("continues the stroke beyond the old window with 18 renders and 17 uploads", async () => {
  const drawFrames = Array.from({ length: 20 }, (_, index) => ({ now: 1100 + index * 1700, render: true, uploadBottom: index > 0 }));
  const frames = [{ now: 0 }, ...drawFrames];
  expect(drawFrames[17].now).toBe(30_000);
  const sample = await sampleFrames(true, frames);
  expect(sample).toMatchObject({ elapsedMs: 33_400, renders: 20, uploads: { top: 0, bottom: 19 } });
});

it("waits for the twentieth render after the old 40-second deadline", async () => {
  const draws = Array.from({ length: 19 }, (_, index) => ({ now: 2000 + index * 2100, render: true, uploadBottom: true }));
  const frames = [{ now: 0 }, ...draws, { now: 40_282 }, { now: 42_000, render: true, uploadBottom: true }];
  const sample = await sampleFrames(true, frames);
  expect(sample).toMatchObject({ elapsedMs: 42_000, renders: 20, uploads: { top: 0, bottom: 20 } });
});

it("ends the active sample at the extended limit when animation ticks outnumber actual renders", async () => {
  const frames = Array.from({ length: 52 }, (_, second) => ({ now: second * 1000, render: second > 0 && second <= 18 }));
  const sample = await sampleFrames(false, frames);
  expect(sample).toMatchObject({ elapsedMs: 50_000, renders: 18, uploads: { top: 0, bottom: 0 } });
});

it("records empty animation callbacks separately from actual draws and LCD uploads", async () => {
  const frames = Array.from({ length: 81 }, (_, index) => ({
    now: index * 100, render: index > 0 && index % 4 === 0, uploadBottom: true,
  }));
  const sample = await sampleFrames(false, frames, true);
  expect(sample).toMatchObject({ p50Ms: 100, elapsedMs: 8_000, renders: 20 });
  expect(sample.trace.renderIntervalsMs).toEqual(Array(19).fill(400));
  expect(sample.trace.animationFrames.slice(0, 4)).toEqual([
    ...Array(3).fill({ intervalMs: 100, renders: 0, topUploads: 0, bottomUploads: 0 }),
    { intervalMs: 100, renders: 1, topUploads: 0, bottomUploads: 1 },
  ]);
  expect(sample.trace.animationFrames).toHaveLength(80);
});
