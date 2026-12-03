/**
 * Emulator audio output: an AudioWorklet ring buffer fed directly by the
 * core (worker or main thread) through a MessagePort, with gentle dynamic
 * rate control so a timer-paced core and the audio clock never drift apart.
 * Counts underruns (render quanta that found the buffer empty).
 */

import workletUrl from "./audio.worklet?worker&url";
import { EmuAudioProcessor, type AudioControl, type AudioStats } from "./audioProcessor";

export type { AudioStats } from "./audioProcessor";

/**
 * Plays the emulator's audio. Normally an AudioWorklet does the resampling on the audio
 * thread; AudioWorklet only exists in secure contexts, so a device on http://<lan-ip>
 * runs the same processor on the main thread through a ScriptProcessorNode instead.
 */
export class AudioOut {
  readonly ctx: AudioContext;
  private node: AudioWorkletNode | null = null;
  private script: ScriptProcessorNode | null = null;
  private local: EmuAudioProcessor | null = null;
  private ready: Promise<void>;

  constructor(ctx?: AudioContext) {
    this.ctx = ctx ?? new AudioContext({ latencyHint: "interactive" });
    if (this.ctx.audioWorklet) {
      this.ready = this.ctx.audioWorklet.addModule(workletUrl).then(() => {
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
    const local = new EmuAudioProcessor(this.ctx.sampleRate);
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

  private send(message: AudioControl, transfer: Transferable[] = []) {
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
    if (this.local) return this.local.stats();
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
