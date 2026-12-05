import { describe, expect, it } from "vitest";
import { AudioOut } from "../../../client/src/emu/audio";
import { EmuAudioProcessor } from "../../../client/src/emu/audioProcessor";

const ramp = (frames: number) => {
  const samples = new Float32Array(frames * 2);
  for (let i = 0; i < frames; i++) samples[i * 2] = samples[i * 2 + 1] = i / frames;
  return samples;
};

describe("emulator audio", () => {
  it("advances the read pointer once per consumed frame when downsampling 48 kHz to 44.1 kHz", () => {
    const p = new EmuAudioProcessor(44_100);
    const frames = 8000;
    p.push(ramp(frames), 48_000);
    const out: number[] = [];
    for (let q = 0; q < 20; q++) {
      const L = new Float32Array(128), R = new Float32Array(128);
      p.process([], [[L, R]]);
      out.push(...L);
    }
    const consumed = frames - p["n"];
    // The ring's read pointer and fill must agree.
    expect(p["r"]).toBe(consumed % p["cap"]);
    // Output stays a rising ramp: no frame is replayed after the pointer falls behind.
    for (let i = 1; i < out.length; i++) expect(out[i]).toBeGreaterThan(out[i - 1]);
    expect(consumed / out.length).toBeCloseTo(48_000 / 44_100, 1);
  });

  it("plays on the main thread where AudioWorklet is missing (plain-HTTP LAN pages)", async () => {
    let script: { onaudioprocess: ((e: unknown) => void) | null; connected: boolean } | null = null;
    const gain = { value: 1 };
    const output = { gain, connect() {}, disconnect() {} };
    const ctx = {
      sampleRate: 48_000,
      audioWorklet: undefined,
      destination: {},
      createGain: () => output,
      createScriptProcessor: () => (script = { onaudioprocess: null, connected: false, connect() { this.connected = true; }, disconnect() {} } as never),
      resume: async () => {},
      close: async () => {},
    } as unknown as AudioContext;
    const out = new AudioOut(ctx);
    await out.whenReady();
    expect(await out.feedPort()).toBeNull(); // the worker posts samples to the main thread instead
    expect(script!.connected).toBe(true);

    out.setVolume(0.5);
    out.push(ramp(9000), 48_000);
    const L = new Float32Array(1024), R = new Float32Array(1024);
    script!.onaudioprocess!({ outputBuffer: { getChannelData: (c: number) => (c ? R : L) } });
    expect(L.some((v) => v > 0)).toBe(true);
    expect(gain.value).toBe(0.5);
    const stats = await out.stats();
    expect(stats).toMatchObject({ quanta: 1, underruns: 0 });

    out.setActive(false);
    expect(gain.value).toBe(0);
    out.setVolume(0.2);
    expect(gain.value).toBe(0);
    expect((await out.stats())?.fill).toBe(0);
    out.setActive(true);
    expect(gain.value).toBe(0.2);
    out.close();
    expect(script!.onaudioprocess).toBeNull();
  });
});
