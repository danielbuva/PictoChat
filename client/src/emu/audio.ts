/**
 * Emulator audio output: an AudioWorklet ring buffer fed directly by the
 * core (worker or main thread) through a MessagePort, with gentle dynamic
 * rate control so a timer-paced core and the audio clock never drift apart.
 * Counts underruns (render quanta that found the buffer empty).
 */

// The worklet runs in the audio rendering thread; shipped as a Blob so it
// needs no extra build step or served file.
/** Exported for tests, which run it outside an AudioWorklet. */
export const WORKLET = /* js */ `
class PcEmuOut extends AudioWorkletProcessor {
  constructor() {
    super();
    this.cap = 1 << 15;                 // stereo frames
    this.buf = new Float32Array(this.cap * 2);
    this.r = 0; this.w = 0; this.n = 0;
    this.pos = 0;                       // fractional read position within current frame
    this.srcRate = sampleRate;
    this.target = 0.06 * sampleRate;    // ~60 ms of buffered audio
    this.primed = false;
    this.underruns = 0; this.quanta = 0; this.overflows = 0; this.starvedFrames = 0;
    this.volume = 1;
    this.port.onmessage = (e) => this.control(e.data);
  }
  control(m) {
    if (m.feed) { m.feed.onmessage = (e) => this.push(e.data.samples, e.data.rate); return; }
    if (m.samples) { this.push(m.samples, m.rate); return; }
    if (m.volume !== undefined) this.volume = m.volume;
    if (m.reset) { this.underruns = 0; this.quanta = 0; this.overflows = 0; this.starvedFrames = 0; }
    if (m.flush) { this.r = this.w = this.n = 0; this.primed = false; }
    if (m.stats) this.port.postMessage({ underruns: this.underruns, quanta: this.quanta, overflows: this.overflows, starvedFrames: this.starvedFrames, fill: this.n / sampleRate * 1000 });
  }
  push(s, rate) {
    if (rate) this.srcRate = rate;
    const frames = s.length >> 1;
    for (let i = 0; i < frames; i++) {
      if (this.n >= this.cap) { this.overflows++; this.r = (this.r + 1) % this.cap; this.n--; }
      this.buf[this.w * 2] = s[i * 2]; this.buf[this.w * 2 + 1] = s[i * 2 + 1];
      this.w = (this.w + 1) % this.cap; this.n++;
    }
    // Start playing once a cushion has built up (and again after a starve).
    if (!this.primed && this.n >= this.target * this.srcRate / sampleRate) this.primed = true;
  }
  process(_in, outputs) {
    const out = outputs[0];
    const L = out[0], R = out[1] || out[0];
    this.quanta++;
    if (!this.primed) { L.fill(0); if (R !== L) R.fill(0); return true; }
    // Rate control: +-0.5% around the nominal ratio, steering the fill toward target.
    const fill = this.n * sampleRate / this.srcRate;
    const adj = Math.max(-0.005, Math.min(0.005, (fill - this.target) / this.target * 0.005));
    const step = this.srcRate / sampleRate * (1 + adj);
    let starved = false;
    for (let i = 0; i < L.length; i++) {
      if (this.n < 2) { L[i] = 0; R[i] = 0; starved = true; this.starvedFrames++; continue; }
      const a = this.r, b = (this.r + 1) % this.cap, t = this.pos;
      L[i] = (this.buf[a * 2] * (1 - t) + this.buf[b * 2] * t) * this.volume;
      R[i] = (this.buf[a * 2 + 1] * (1 - t) + this.buf[b * 2 + 1] * t) * this.volume;
      this.pos += step;
      // Downsampling can consume two source frames per output frame: advance once for each.
      while (this.pos >= 1) { this.pos -= 1; this.r = (this.r + 1) % this.cap; this.n--; }
    }
    if (starved) { this.underruns++; this.primed = false; }
    return true;
  }
}
registerProcessor("pc-emu-out", PcEmuOut);
`;

export interface AudioStats {
  /** Render quanta (128 frames) that ran out of samples. */
  underruns: number;
  quanta: number;
  overflows: number;
  starvedFrames: number;
  /** Buffered audio, ms. */
  fill: number;
}

/** The worklet's processor, run on the main thread (no AudioWorkletProcessor needed). */
interface MainThreadProcessor {
  port: { onmessage: ((e: { data: unknown }) => void) | null; postMessage(data: unknown): void };
  control(message: unknown): void;
  process(inputs: unknown, outputs: Float32Array[][]): boolean;
}

/** Instantiates the worklet source outside an AudioWorklet (shared with tests). */
export function mainThreadProcessor(sampleRate: number): MainThreadProcessor {
  let Ctor: (new () => MainThreadProcessor) | undefined;
  class AudioWorkletProcessor {
    port = { onmessage: null as ((e: { data: unknown }) => void) | null, postMessage(_data: unknown) {} };
  }
  new Function("AudioWorkletProcessor", "sampleRate", "registerProcessor", WORKLET)(
    AudioWorkletProcessor, sampleRate, (_name: string, c: new () => MainThreadProcessor) => { Ctor = c; });
  return new Ctor!();
}

/**
 * Plays the emulator's audio. Normally an AudioWorklet does the resampling on the audio
 * thread; AudioWorklet only exists in secure contexts, so a device on http://<lan-ip>
 * runs the same processor on the main thread through a ScriptProcessorNode instead.
 */
export class AudioOut {
  readonly ctx: AudioContext;
  private node: AudioWorkletNode | null = null;
  private script: ScriptProcessorNode | null = null;
  private local: MainThreadProcessor | null = null;
  private ready: Promise<void>;

  constructor(ctx?: AudioContext) {
    this.ctx = ctx ?? new AudioContext({ latencyHint: "interactive" });
    if (this.ctx.audioWorklet) {
      const url = URL.createObjectURL(new Blob([WORKLET], { type: "text/javascript" }));
      this.ready = this.ctx.audioWorklet.addModule(url).then(() => {
        URL.revokeObjectURL(url);
        this.node = new AudioWorkletNode(this.ctx, "pc-emu-out", { numberOfInputs: 0, outputChannelCount: [2] });
        this.node.connect(this.ctx.destination);
      });
    } else {
      this.ready = Promise.resolve().then(() => this.startMainThread()).catch(() => {
        // No way to play audio here: the game still runs, silently.
        this.local = null;
      });
    }
  }

  private startMainThread() {
    const local = mainThreadProcessor(this.ctx.sampleRate);
    // ~21 ms per callback at 48 kHz; the processor keeps its own ~60 ms cushion.
    const script = this.ctx.createScriptProcessor(1024, 1, 2);
    script.onaudioprocess = (e) => {
      const out = e.outputBuffer;
      local.process([], [[out.getChannelData(0), out.getChannelData(1)]]);
    };
    script.connect(this.ctx.destination);
    this.local = local;
    this.script = script;
  }

  private send(message: object, transfer: Transferable[] = []) {
    if (this.node) this.node.port.postMessage(message, transfer);
    else this.local?.control(message);
  }

  whenReady() {
    return this.ready;
  }

  /**
   * A port the producer (e.g. the worker) can post `{samples, rate}` to directly, or null
   * when audio plays on the main thread: the producer then posts samples here via push().
   */
  async feedPort(): Promise<MessagePort | null> {
    await this.ready;
    if (!this.node) return null;
    const ch = new MessageChannel();
    this.node.port.postMessage({ feed: ch.port1 }, [ch.port1]);
    return ch.port2;
  }

  push(samples: Float32Array, rate: number) {
    this.send({ samples, rate }, [samples.buffer]);
  }

  setVolume(v: number) {
    this.send({ volume: v });
  }

  flush() {
    this.send({ flush: true });
  }

  resetStats() {
    this.send({ reset: true });
  }

  async stats(): Promise<AudioStats | null> {
    await this.ready;
    const local = this.local;
    if (local) {
      // The main-thread processor answers through its shim port.
      return new Promise((resolve) => {
        const post = local.port.postMessage;
        local.port.postMessage = (data) => { local.port.postMessage = post; resolve(data as AudioStats); };
        local.control({ stats: true });
      });
    }
    if (!this.node) return null;
    const port = this.node.port;
    return new Promise((resolve) => {
      const prev = port.onmessage;
      port.onmessage = (e) => {
        port.onmessage = prev;
        resolve(e.data as AudioStats);
      };
      port.postMessage({ stats: true });
    });
  }

  resume() {
    return this.ctx.resume();
  }

  async close() {
    this.node?.disconnect();
    this.script?.disconnect();
    if (this.script) this.script.onaudioprocess = null;
    await this.ctx.close();
  }
}
