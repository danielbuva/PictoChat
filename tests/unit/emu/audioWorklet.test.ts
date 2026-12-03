import { describe, expect, it } from "vitest";
import { WORKLET } from "../../../client/src/emu/audio";

interface Processor {
  r: number; n: number; cap: number;
  push(samples: Float32Array, rate?: number): void;
  process(inputs: unknown, outputs: Float32Array[][]): boolean;
}

/** Runs the worklet source with the globals an AudioWorkletGlobalScope provides. */
function worklet(sampleRate: number): Processor {
  let Ctor: new () => Processor = undefined as never;
  class AudioWorkletProcessor { port = { onmessage: null as unknown, postMessage() {} }; }
  new Function("AudioWorkletProcessor", "sampleRate", "registerProcessor", WORKLET)(
    AudioWorkletProcessor, sampleRate, (_: string, c: new () => Processor) => { Ctor = c; });
  return new Ctor();
}

describe("emulator audio worklet", () => {
  it("advances the read pointer once per consumed frame when downsampling 48 kHz to 44.1 kHz", () => {
    const p = worklet(44_100);
    // A ramp, so repeated or skipped source frames show up in the output.
    const frames = 8000;
    const samples = new Float32Array(frames * 2);
    for (let i = 0; i < frames; i++) samples[i * 2] = samples[i * 2 + 1] = i / frames;
    p.push(samples, 48_000);
    const out: number[] = [];
    for (let q = 0; q < 20; q++) {
      const L = new Float32Array(128), R = new Float32Array(128);
      p.process([], [[L, R]]);
      out.push(...L);
    }
    const consumed = frames - p.n;
    // The ring's read pointer and fill must agree.
    expect(p.r).toBe(consumed % p.cap);
    // Output stays a rising ramp: no frame is replayed after the pointer falls behind.
    for (let i = 1; i < out.length; i++) expect(out[i]).toBeGreaterThan(out[i - 1]);
    // About 48/44.1 source frames per output frame.
    expect(consumed / out.length).toBeCloseTo(48_000 / 44_100, 1);
  });
});
