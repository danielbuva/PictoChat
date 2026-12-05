import { EmuAudioProcessor, type AudioControl } from "./audioProcessor";

declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare const sampleRate: number;
declare function registerProcessor(name: string, processor: typeof AudioWorkletProcessor): void;

class PcEmuOut extends AudioWorkletProcessor {
  private readonly processor = new EmuAudioProcessor(sampleRate);

  constructor() {
    super();
    this.port.onmessage = ({ data }: MessageEvent<AudioControl>) => {
      this.processor.control(data);
      if (data.stats) this.port.postMessage(this.processor.stats());
    };
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][]) {
    return this.processor.process(inputs, outputs);
  }
}

registerProcessor("pc-emu-out", PcEmuOut);
