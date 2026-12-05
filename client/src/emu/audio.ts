/**
 * Emulator audio output: an AudioWorklet ring buffer fed directly by the
 * core (worker or main thread) through a MessagePort, with gentle dynamic
 * rate control so a timer-paced core and the audio clock never drift apart.
 * Counts underruns (render quanta that found the buffer empty).
 */

import workletUrl from "./audio.worklet?worker&url";
import { EmuAudioProcessor, type AudioControl, type AudioStats } from "./audioProcessor";

export type { AudioStats } from "./audioProcessor";
const modules = new WeakMap<AudioContext, Promise<void>>();

/**
 * Plays the emulator's audio. Normally an AudioWorklet does the resampling on the audio
 * thread; AudioWorklet only exists in secure contexts, so a device on http://<lan-ip>
 * runs the same processor on the main thread through a ScriptProcessorNode instead.
 */
export class AudioOut {
  private readonly output: GainNode;
  private node: AudioWorkletNode | null = null;
  private script: ScriptProcessorNode | null = null;
  private local: EmuAudioProcessor | null = null;
  private ready: Promise<void>;
  private active = true;
  private volume = 1;
  private closed = false;

  constructor(private readonly ctx: AudioContext) {
    this.output = ctx.createGain();
    this.output.connect(ctx.destination);
    this.ready = this.startOutput();
  }

  private async startOutput() {
    try {
      if (this.ctx.audioWorklet) {
        let module = modules.get(this.ctx);
        if (!module) {
          module = this.ctx.audioWorklet.addModule(workletUrl).catch((error: unknown) => {
            modules.delete(this.ctx);
            throw error;
          });
          modules.set(this.ctx, module);
        }
        await module;
        if (this.closed) return;
        this.node = new AudioWorkletNode(this.ctx, "pc-emu-out", { numberOfInputs: 0, outputChannelCount: [2] });
        this.node.connect(this.output);
        return;
      }
    } catch {
      // Worklet loading can fail independently of the emulator.
    }
    if (!this.closed) {
      try { this.startMainThread(); } catch { /* The game can still run silently. */ }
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
    script.connect(this.output);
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
    this.volume = v;
    this.output.gain.value = this.active ? v : 0;
  }

  setActive(active: boolean) {
    if (active === this.active) return;
    this.active = active;
    this.setVolume(this.volume);
    this.flush();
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

  close() {
    this.closed = true;
    this.output.disconnect();
    this.node?.disconnect();
    this.node?.port.close();
    this.script?.disconnect();
    if (this.script) this.script.onaudioprocess = null;
    this.node = this.script = this.local = null;
  }
}
