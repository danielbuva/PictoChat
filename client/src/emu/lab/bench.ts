/**
 * In-page benchmark procedures (DEV ONLY). Driven by scripts/emu-bench/run.mjs
 * through Playwright, identically for every core and configuration. Every
 * measurement runs in the page so the numbers include the real hand-off path
 * (worker → main thread → canvas).
 */
import type { WasmCore } from "../WasmCore";
import { DS_FPS, DS_W, KEY } from "../types";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const raf = () => new Promise<number>((r) => requestAnimationFrame(r));

function pct(values: number[], q: number) {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
}

function summary(values: number[]) {
  return { n: values.length, p50: pct(values, 0.5), p95: pct(values, 0.95), p99: pct(values, 0.99), max: values.length ? Math.max(...values) : 0 };
}

/** Collects main-thread long tasks and rAF intervals while active. */
class MainThreadProbe {
  longTasks: number[] = [];
  rafGaps: number[] = [];
  presentGaps: number[] = [];
  /** Event-loop lag: how late a 10 ms timer fires (input/network responsiveness). */
  lag: number[] = [];
  private obs: PerformanceObserver | null = null;
  private running = false;
  private off: (() => void) | null = null;

  start(core: WasmCore) {
    this.running = true;
    try {
      this.obs = new PerformanceObserver((list) => {
        for (const e of list.getEntries()) this.longTasks.push(e.duration);
      });
      this.obs.observe({ type: "longtask", buffered: false });
    } catch {
      this.obs = null; // WebKit: no longtask entries
    }
    let last = performance.now();
    const loop = (t: number) => {
      if (!this.running) return;
      this.rafGaps.push(t - last);
      last = t;
      requestAnimationFrame(loop);
    };
    requestAnimationFrame((t) => {
      last = t;
      requestAnimationFrame(loop);
    });
    // Timer lateness: a 10 ms timeout that fires late means the main thread was busy.
    const tickLag = () => {
      const due = performance.now() + 10;
      setTimeout(() => {
        this.lag.push(Math.max(0, performance.now() - due));
        if (this.running) tickLag();
      }, 10);
    };
    tickLag();
    let lastFrame = 0;
    this.off = core.onFrame(() => {
      const now = performance.now();
      if (lastFrame) this.presentGaps.push(now - lastFrame);
      lastFrame = now;
    });
  }

  stop() {
    this.running = false;
    this.obs?.disconnect();
    this.off?.();
    return {
      longTaskSupported: this.obs !== null,
      longTasks: this.longTasks.length,
      longTaskMs: this.longTasks.reduce((a, b) => a + b, 0),
      raf: summary(this.rafGaps),
      rafOver50ms: this.rafGaps.filter((g) => g > 50).length,
      present: summary(this.presentGaps),
      eventLoopLag: summary(this.lag),
    };
  }
}

async function memory(core: WasmCore) {
  const stats = await core.runnerStats();
  const out: Record<string, number | string | null> = { wasmBytes: stats.wasmBytes };
  const perf = performance as Performance & {
    measureUserAgentSpecificMemory?: () => Promise<{ bytes: number }>;
    memory?: { usedJSHeapSize: number; totalJSHeapSize: number };
  };
  if (perf.measureUserAgentSpecificMemory && (globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated) {
    try {
      out.uaSpecificBytes = (await perf.measureUserAgentSpecificMemory()).bytes;
      out.method = "measureUserAgentSpecificMemory";
      return out;
    } catch {
      /* fall through */
    }
  }
  out.method = perf.memory ? "performance.memory (main-thread JS heap) + wasm memory" : "wasm memory only";
  out.jsHeapUsed = perf.memory?.usedJSHeapSize ?? null;
  return out;
}

export interface SpeedResult {
  seconds: number;
  frames: number;
  emulatedFps: number;
  speedVsHardware: number;
  coreMs: { p50: number; p95: number; p99: number; max: number };
  paceDropped: number;
  displayDropped: number;
  presented: number;
  main: ReturnType<MainThreadProbe["stop"]>;
  audio: unknown;
}

async function run(core: WasmCore, speed: number, seconds: number): Promise<SpeedResult> {
  core.setSpeed(speed);
  await sleep(300); // settle after the mode switch
  await core.runnerStats(true);
  core.resetAudioStats();
  const probe = new MainThreadProbe();
  probe.start(core);
  const t0 = performance.now();
  await sleep(seconds * 1000);
  const wall = (performance.now() - t0) / 1000;
  const main = probe.stop();
  const s = await core.runnerStats(true);
  const audio = await core.audioStats();
  const fps = s.frames / (s.wallMs / 1000);
  return {
    seconds: wall,
    frames: s.frames,
    emulatedFps: fps,
    speedVsHardware: fps / DS_FPS,
    coreMs: { p50: s.p50, p95: s.p95, p99: s.p99, max: s.max },
    paceDropped: s.paceDropped,
    displayDropped: s.displayDropped,
    presented: s.presented,
    main,
    audio,
  };
}

/** Bit-cell decoding of the dual-screen-input fixture (tests/fixtures/roms/LAYOUT.md). */
function cellOn(screen: Uint8ClampedArray, col: number, row: number) {
  const i = ((row * 16 + 8) * DS_W + col * 16 + 8) * 4;
  return Math.max(screen[i], screen[i + 1], screen[i + 2]) > 128;
}
function cellIsGreen(screen: Uint8ClampedArray, col: number, row: number) {
  const i = ((row * 16 + 8) * DS_W + col * 16 + 8) * 4;
  return screen[i + 1] > 160 && screen[i] < 96 && screen[i + 2] < 96;
}
function decode(screen: Uint8ClampedArray, row: number, col0: number, bits: number) {
  let v = 0;
  for (let b = 0; b < bits; b++) v = (v << 1) | (cellOn(screen, col0 + b, row) ? 1 : 0);
  return v;
}

/**
 * Input → display latency on the dual-screen-input fixture: press B, wait for
 * the B echo cell on the bottom screen to light. Reports wall ms until the
 * frame reached the main thread, until the next animation frame after that
 * (≈ when it can be on screen), and emulated frames elapsed.
 */
async function latency(core: WasmCore, trials: number) {
  const toFrame: number[] = [];
  const toPaint: number[] = [];
  const frames: number[] = [];
  core.setSpeed(1);
  for (let i = 0; i < trials; i++) {
    await sleep(120 + Math.random() * 180);
    let t0 = 0;
    let f0 = 0;
    const seen = new Promise<void>((resolve) => {
      const off = core.onFrame((_top, bottom) => {
        if (!t0 || !cellIsGreen(bottom, 1, 0)) return;
        toFrame.push(performance.now() - t0);
        frames.push(core.stats().frames - f0);
        off();
        void raf().then(() => {
          toPaint.push(performance.now() - t0);
          resolve();
        });
      });
    });
    f0 = core.stats().frames;
    t0 = performance.now();
    core.setInput({ keys: KEY.B, touch: { down: false, x: 0, y: 0 } });
    await Promise.race([seen, sleep(2000)]);
    core.setInput({ keys: 0, touch: { down: false, x: 0, y: 0 } });
    await sleep(100);
  }
  return { trials, timeouts: trials - toFrame.length, toFrameMs: summary(toFrame), toPaintMs: summary(toPaint), emulatedFrames: summary(frames) };
}

/** Echo check: touch + buttons appear correctly on the bottom screen. */
async function echo(core: WasmCore) {
  core.setInput({ keys: KEY.X | KEY.RIGHT, touch: { down: true, x: 100, y: 50 } });
  await sleep(250);
  const got = await new Promise<{ x: number; y: number; xKey: boolean; right: boolean }>((resolve) => {
    const off = core.onFrame((_t, bottom) => {
      off();
      resolve({ x: decode(bottom, 1, 0, 8), y: decode(bottom, 1, 8, 8), xKey: cellIsGreen(bottom, 10, 0), right: cellIsGreen(bottom, 4, 0) });
    });
  });
  core.setInput({ keys: 0, touch: { down: false, x: 0, y: 0 } });
  await sleep(100);
  return { ...got, touchError: Math.max(Math.abs(got.x - 100), Math.abs(got.y - 50)), ok: got.xKey && got.right && Math.abs(got.x - 100) <= 1 && Math.abs(got.y - 50) <= 1 };
}

async function pressA(core: WasmCore, times: number) {
  for (let i = 0; i < times; i++) {
    core.setInput({ keys: KEY.A, touch: { down: false, x: 0, y: 0 } });
    await sleep(120);
    core.setInput({ keys: 0, touch: { down: false, x: 0, y: 0 } });
    await sleep(150);
  }
}

function nextFrame(core: WasmCore) {
  return new Promise<{ top: Uint8ClampedArray; bottom: Uint8ClampedArray }>((resolve) => {
    const off = core.onFrame((top, bottom) => {
      off();
      resolve({ top: top.slice(), bottom: bottom.slice() });
    });
  });
}

/**
 * Save round trip: press A three times (the fixture writes a counter to card
 * EEPROM each time), read the save, boot a fresh core with it, and check the
 * fixture reports it loaded counter = previous + 3 at boot.
 */
async function saveRoundTrip(core: WasmCore, makeCore: () => Promise<WasmCore>, rom: Uint8Array) {
  core.setSpeed(1);
  const before = decode((await nextFrame(core)).bottom, 2, 0, 16);
  await pressA(core, 3);
  // Some cores debounce file writes (melonDS 0.9 libretro: 2 s wall clock).
  await sleep(2600);
  const after = decode((await nextFrame(core)).bottom, 2, 0, 16);
  const save = await core.flushSave();
  const fresh = await makeCore();
  await fresh.loadRom(rom, save);
  fresh.start();
  await sleep(1500);
  const f = await nextFrame(fresh);
  const loaded = decode(f.bottom, 2, 0, 16);
  const bootGreen = cellIsGreen(f.bottom, 0, 3);
  await fresh.destroy();
  return { before, after, saveBytes: save?.length ?? 0, reloadedCounter: loaded, bootLoaded: bootGreen, ok: after === before + 3 && loaded === after && bootGreen };
}

/** Frame counter on the top screen of the fixture (sanity that frames advance). */
async function frameCounter(core: WasmCore) {
  return decode((await nextFrame(core)).top, 8, 0, 16);
}

export const bench = { run, latency, echo, saveRoundTrip, memory, frameCounter, nextFrame, sleep };
export type Bench = typeof bench;
