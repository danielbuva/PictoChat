export interface AudioStats {
  /** Render quanta (128 frames) that ran out of samples. */
  underruns: number;
  quanta: number;
  overflows: number;
  starvedFrames: number;
  /** Buffered audio, ms. */
  fill: number;
}

export interface AudioControl {
  feed?: MessagePort;
  samples?: Float32Array;
  rate?: number;
  volume?: number;
  reset?: boolean;
  flush?: boolean;
  stats?: boolean;
}

/** Stereo ring buffer and resampler, shared by worklet and main-thread audio. */
export class EmuAudioProcessor {
  private readonly cap = 1 << 15;
  private readonly buf = new Float32Array(this.cap * 2);
  private r = 0;
  private w = 0;
  private n = 0;
  private pos = 0;
  private srcRate: number;
  private readonly target: number;
  private primed = false;
  private underruns = 0;
  private quanta = 0;
  private overflows = 0;
  private starvedFrames = 0;
  private volume = 1;
  /** Declick envelope: underruns fade the last frame out and playback fades back in. */
  private gain = 0;
  private lastL = 0;
  private lastR = 0;
  private readonly fade: number;

  constructor(private readonly sampleRate: number) {
    this.srcRate = sampleRate;
    this.target = 0.06 * sampleRate;
    // ~4 ms ramps: inaudible as a fade, but no step for the speaker to click on.
    this.fade = 1 / (0.004 * sampleRate);
  }

  control(message: AudioControl) {
    if (message.feed) {
      message.feed.onmessage = ({ data }: MessageEvent<{ samples: Float32Array; rate?: number }>) => this.push(data.samples, data.rate);
      return;
    }
    if (message.samples) this.push(message.samples, message.rate);
    if (message.volume !== undefined) this.volume = message.volume;
    if (message.reset) this.underruns = this.quanta = this.overflows = this.starvedFrames = 0;
    if (message.flush) {
      this.r = this.w = this.n = this.pos = 0;
      this.primed = false;
      this.gain = this.lastL = this.lastR = 0;
    }
  }

  stats(): AudioStats {
    return {
      underruns: this.underruns,
      quanta: this.quanta,
      overflows: this.overflows,
      starvedFrames: this.starvedFrames,
      fill: this.n / this.sampleRate * 1000,
    };
  }

  push(samples: Float32Array, rate?: number) {
    if (rate) this.srcRate = rate;
    const frames = samples.length >> 1;
    for (let i = 0; i < frames; i++) {
      if (this.n >= this.cap) {
        this.overflows++;
        this.r = (this.r + 1) % this.cap;
        this.n--;
      }
      this.buf[this.w * 2] = samples[i * 2];
      this.buf[this.w * 2 + 1] = samples[i * 2 + 1];
      this.w = (this.w + 1) % this.cap;
      this.n++;
    }
    // Start playing once a cushion has built up, including after a starve.
    if (!this.primed && this.n >= this.target * this.srcRate / this.sampleRate) this.primed = true;
  }

  process(_inputs: unknown, outputs: Float32Array[][]) {
    const [left, right = left] = outputs[0];
    this.quanta++;
    if (!this.primed) {
      for (let i = 0; i < left.length; i++) this.release(left, right, i);
      return true;
    }

    // Rate control steers the fill toward target by adjusting the ratio up to 0.5%.
    const fill = this.n * this.sampleRate / this.srcRate;
    const adjustment = Math.max(-0.005, Math.min(0.005, (fill - this.target) / this.target * 0.005));
    const step = this.srcRate / this.sampleRate * (1 + adjustment);
    let starved = false;
    for (let i = 0; i < left.length; i++) {
      if (this.n < 2) {
        // Starved: fade the held frame out instead of stepping to zero, which
        // repeats as a buzz while the emulator falls behind and re-primes.
        this.release(left, right, i);
        starved = true;
        this.starvedFrames++;
        continue;
      }
      const a = this.r;
      const b = (this.r + 1) % this.cap;
      const t = this.pos;
      this.lastL = (this.buf[a * 2] * (1 - t) + this.buf[b * 2] * t) * this.volume;
      this.lastR = (this.buf[a * 2 + 1] * (1 - t) + this.buf[b * 2 + 1] * t) * this.volume;
      this.gain = Math.min(1, this.gain + this.fade);
      left[i] = this.lastL * this.gain;
      right[i] = this.lastR * this.gain;
      this.pos += step;
      // Downsampling can consume two source frames per output frame.
      while (this.pos >= 1) {
        this.pos -= 1;
        this.r = (this.r + 1) % this.cap;
        this.n--;
      }
    }
    if (starved) {
      this.underruns++;
      this.primed = false;
    }
    return true;
  }

  /** Output the last frame while fading it to silence. */
  private release(left: Float32Array, right: Float32Array, i: number) {
    this.gain = Math.max(0, this.gain - this.fade);
    left[i] = this.lastL * this.gain;
    if (right !== left) right[i] = this.lastR * this.gain;
  }
}
