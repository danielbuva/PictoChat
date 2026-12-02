/**
 * Thin synchronous wrapper around a core compiled with our `pc_*` C ABI
 * (scripts/cores/melonds/frontend and scripts/cores/libretro shim). Runs in a
 * worker or on the main thread; knows nothing about pacing, audio output or
 * the virtual console.
 */
import { DS_H, DS_W, type BiosSet } from "./types";

/** The subset of an Emscripten module we use. */
export interface PcModule {
  HEAPU8: Uint8Array;
  HEAP16: Int16Array;
  HEAPU32: Uint32Array;
  stringToNewUTF8?(s: string): number;
  _pc_init(rate: number): number;
  _pc_malloc(n: number): number;
  _pc_free(p: number): void;
  _pc_set_bios(a9: number, n9: number, a7: number, n7: number, fw: number, nfw: number): number;
  _pc_load_rom(rom: number, len: number, save: number, saveLen: number): number;
  _pc_run_frame(draw: number): number;
  _pc_framebuffer(): number;
  _pc_frame_width?(): number;
  _pc_frame_height?(): number;
  _pc_audio(out: number, max: number): number;
  _pc_sample_rate?(): number;
  _pc_set_input(keys: number, touching: number, x: number, y: number, lid: number): void;
  _pc_save_ptr(): number;
  _pc_save_size(): number;
  _pc_save_dirty(): number;
  _pc_save_take_dirty(): number;
  _pc_set_option?(key: number, value: number): void;
  _pc_set_threaded_3d?(on: number): void;
  _pc_unload(): void;
}

export type PcFactory = (opts: Record<string, unknown>) => Promise<PcModule>;

export interface LoadedModule {
  module: PcModule;
  /** Fetch + compile + instantiate, ms. */
  initMs: number;
}

// A native dynamic import the bundler cannot see or rewrite: core glue lives in
// client/public (served as-is, never bundled), and Vite's dev server refuses
// `import()` of public files through its module pipeline.
const nativeImport = new Function("u", "return import(u)") as (url: string) => Promise<unknown>;

/** Imports the core's ES module glue from a static URL (never bundled). */
export async function loadModule(url: string, wasmUrl?: string): Promise<LoadedModule> {
  const t0 = performance.now();
  const glue = (await nativeImport(new URL(url, location.href).href)) as { default: PcFactory };
  const base = new URL(url, location.href);
  const module = await glue.default({
    locateFile: (file: string) => (file.endsWith(".wasm") && wasmUrl ? new URL(wasmUrl, base).href : new URL(file, base).href),
    print: () => {},
    printErr: (s: string) => console.debug("[core]", s),
  });
  return { module, initMs: performance.now() - t0 };
}

const AUDIO_MAX = 4096;

export class PcCore {
  readonly sampleRate: number;
  private audioPtr: number;
  private loaded = false;

  constructor(readonly m: PcModule, requestedRate = 48000) {
    m._pc_init(requestedRate);
    this.audioPtr = m._pc_malloc(AUDIO_MAX * 4);
    this.sampleRate = requestedRate;
  }

  /** The rate the loaded game's audio comes out at (libretro cores pick their own). */
  get outputRate(): number {
    return this.m._pc_sample_rate?.() || this.sampleRate;
  }

  setOption(key: string, value: string) {
    const m = this.m;
    if (!m._pc_set_option || !m.stringToNewUTF8) return;
    const k = m.stringToNewUTF8(key);
    const v = m.stringToNewUTF8(value);
    m._pc_set_option(k, v);
    m._pc_free(k);
    m._pc_free(v);
  }

  private copyIn(bytes: Uint8Array | undefined | null): [number, number] {
    if (!bytes || bytes.length === 0) return [0, 0];
    const p = this.m._pc_malloc(bytes.length);
    this.m.HEAPU8.set(bytes, p);
    return [p, bytes.length];
  }

  setBios(bios?: BiosSet) {
    const a9 = this.copyIn(bios?.arm9);
    const a7 = this.copyIn(bios?.arm7);
    const fw = this.copyIn(bios?.firmware);
    this.m._pc_set_bios(a9[0], a9[1], a7[0], a7[1], fw[0], fw[1]);
    for (const [p] of [a9, a7, fw]) if (p) this.m._pc_free(p);
  }

  load(rom: Uint8Array, save?: Uint8Array | null) {
    const [rp, rl] = this.copyIn(rom);
    const [sp, sl] = this.copyIn(save);
    const r = this.m._pc_load_rom(rp, rl, sp, sl);
    this.m._pc_free(rp);
    if (sp) this.m._pc_free(sp);
    if (r !== 0) throw new Error(`core rejected the ROM (${r})`);
    this.loaded = true;
    this.m._pc_save_take_dirty();
  }

  get isLoaded() {
    return this.loaded;
  }

  setInput(keys: number, touching: boolean, x: number, y: number, lid: boolean) {
    this.m._pc_set_input(keys, touching ? 1 : 0, Math.round(x), Math.round(y), lid ? 1 : 0);
  }

  runFrame(draw: boolean) {
    this.m._pc_run_frame(draw ? 1 : 0);
  }

  /** Copies the latest frame (top then bottom, RGBA, 256×384) into `dst`. */
  readFrame(dst: Uint8ClampedArray) {
    const m = this.m;
    const ptr = m._pc_framebuffer();
    if (!ptr) return;
    const w = m._pc_frame_width?.() ?? DS_W;
    const h = m._pc_frame_height?.() ?? DS_H * 2;
    if (w === DS_W && h === DS_H * 2) {
      dst.set(m.HEAPU8.subarray(ptr, ptr + DS_W * DS_H * 2 * 4));
      return;
    }
    // Upscaled output (e.g. a core's internal-resolution option): nearest-sample to native.
    const src = new Uint32Array(m.HEAPU8.buffer, ptr, w * h);
    const out = new Uint32Array(dst.buffer, dst.byteOffset, DS_W * DS_H * 2);
    for (let y = 0; y < DS_H * 2; y++) {
      const sy = Math.floor((y * h) / (DS_H * 2)) * w;
      for (let x = 0; x < DS_W; x++) out[y * DS_W + x] = src[sy + Math.floor((x * w) / DS_W)];
    }
  }

  /** Drains queued audio as interleaved stereo float32. */
  drainAudio(): Float32Array {
    const m = this.m;
    const chunks: Float32Array[] = [];
    let total = 0;
    for (;;) {
      const n = m._pc_audio(this.audioPtr, AUDIO_MAX);
      if (n <= 0) break;
      const s16 = m.HEAP16.subarray(this.audioPtr >> 1, (this.audioPtr >> 1) + n * 2);
      const f = new Float32Array(n * 2);
      for (let i = 0; i < f.length; i++) f[i] = s16[i] / 32768;
      chunks.push(f);
      total += f.length;
      if (n < AUDIO_MAX) break;
    }
    if (chunks.length === 1) return chunks[0];
    const out = new Float32Array(total);
    let o = 0;
    for (const c of chunks) {
      out.set(c, o);
      o += c.length;
    }
    return out;
  }

  readSave(): Uint8Array | null {
    const p = this.m._pc_save_ptr();
    const n = this.m._pc_save_size();
    if (!p || n <= 0) return null;
    return this.m.HEAPU8.slice(p, p + n);
  }

  saveDirty(): boolean {
    return this.m._pc_save_dirty() !== 0;
  }

  takeSaveDirty(): boolean {
    return this.m._pc_save_take_dirty() !== 0;
  }

  wasmBytes(): number {
    return this.m.HEAPU8.buffer.byteLength;
  }

  unload() {
    this.m._pc_unload();
    this.loaded = false;
  }
}
