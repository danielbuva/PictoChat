import type { ConsoleModel } from "../store/profile";
import type { SoundName } from "./types";

/**
 * Original, synthesized UI sounds (WebAudio), so we ship no proprietary audio.
 * Each is a tiny square/triangle-wave chirp in the spirit of handheld UI blips.
 */
let ac: AudioContext | null = null;
let master: GainNode | null = null;
let volume = 0.5;

function ensure() {
  if (!ac) {
    try {
      ac = new AudioContext();
      master = ac.createGain();
      master.gain.value = volume;
      master.connect(ac.destination);
    } catch {
      return null;
    }
  }
  if (ac.state === "suspended") void ac.resume().catch(() => {});
  return ac;
}

const volumeListeners = new Set<(v: number) => void>();

export function setVolume(v: number) {
  volume = Math.max(0, Math.min(1, v));
  if (master) master.gain.value = volume;
  for (const fn of volumeListeners) fn(volume);
}
/** Follow the console's volume slider (game audio). Returns an unsubscribe. */
export function onVolume(fn: (v: number) => void) {
  volumeListeners.add(fn);
  return () => volumeListeners.delete(fn);
}
export function getVolume() {
  return volume;
}

/**
 * One voice: an oscillator note, or band-passed white noise when `type` is
 * "noise" (freq = band centre). Noise gives the paper-scratch textures.
 */
type Note = [freq: number, start: number, dur: number, type?: OscillatorType | "noise", gain?: number];

let noiseBuf: AudioBuffer | null = null;
function noise(ctx: AudioContext) {
  if (!noiseBuf) {
    noiseBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.5), ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    // Deterministic LCG so the texture is identical every session.
    let x = 0x2545f491;
    for (let i = 0; i < d.length; i++) {
      x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
      d[i] = (x / 0xffffffff) * 2 - 1;
    }
  }
  return noiseBuf;
}

const SOUNDS: Record<SoundName, Note[]> = {
  tap: [[1320, 0, 0.03, "square", 0.08]],
  key: [[1760, 0, 0.025, "square", 0.06]],
  pen: [[2400, 0, 0.012, "triangle", 0.03]],
  select: [
    [988, 0, 0.05, "square", 0.08],
    [1319, 0.05, 0.07, "square", 0.08],
  ],
  back: [
    [880, 0, 0.05, "square", 0.08],
    [660, 0.05, 0.07, "square", 0.08],
  ],
  send: [
    [784, 0, 0.06, "triangle", 0.18],
    [1047, 0.06, 0.06, "triangle", 0.18],
    [1568, 0.12, 0.12, "triangle", 0.18],
  ],
  receive: [
    [1568, 0, 0.07, "triangle", 0.16],
    [1175, 0.08, 0.1, "triangle", 0.16],
  ],
  join: [
    [659, 0, 0.08, "triangle", 0.15],
    [880, 0.09, 0.08, "triangle", 0.15],
    [1319, 0.18, 0.14, "triangle", 0.15],
  ],
  leave: [
    [1319, 0, 0.08, "triangle", 0.15],
    [880, 0.09, 0.08, "triangle", 0.15],
    [659, 0.18, 0.14, "triangle", 0.15],
  ],
  error: [
    [220, 0, 0.12, "square", 0.08],
    [196, 0.12, 0.16, "square", 0.08],
  ],
  // Original power-on chime: a soft rising major-sixth figure with a bell-like
  // octave shimmer. Deliberately unlike any real console jingle.
  boot: [
    [659, 0, 0.16, "sine", 0.16],
    [988, 0.11, 0.18, "sine", 0.16],
    [1319, 0.22, 0.55, "sine", 0.18],
    [2637, 0.22, 0.35, "triangle", 0.04],
    [1109, 0.24, 0.5, "sine", 0.08],
  ],
  wake: [
    [1175, 0, 0.05, "triangle", 0.14],
    [1760, 0.05, 0.09, "triangle", 0.14],
  ],
  alarm: [
    [2093, 0, 0.07, "square", 0.07],
    [2093, 0.12, 0.07, "square", 0.07],
    [2093, 0.24, 0.07, "square", 0.07],
    [2093, 0.36, 0.07, "square", 0.07],
  ],
  brightness: [[1568, 0, 0.04, "triangle", 0.12]],

  // ---- PictoChat (original synthesized effects) ----------------------------
  // Own entry: a brighter, longer rising figure than someone else joining.
  enter: [
    [523, 0, 0.08, "triangle", 0.15],
    [784, 0.08, 0.08, "triangle", 0.15],
    [1047, 0.16, 0.08, "triangle", 0.15],
    [1568, 0.24, 0.22, "triangle", 0.15],
  ],
  // Birthday: a short celebratory flourish (original, not the song).
  birthday: [
    [1047, 0.3, 0.07, "square", 0.07],
    [1319, 0.38, 0.07, "square", 0.07],
    [1568, 0.46, 0.07, "square", 0.07],
    [2093, 0.54, 0.25, "triangle", 0.12],
    [2637, 0.54, 0.2, "sine", 0.05],
  ],
  scribble: [[3200, 0, 0.035, "noise", 0.05]],
  erase: [[900, 0, 0.05, "noise", 0.06]],
  clear: [
    [1800, 0, 0.18, "noise", 0.09],
    [700, 0.05, 0.16, "noise", 0.07],
    [523, 0.02, 0.12, "triangle", 0.06],
  ],
  copy: [
    [1175, 0, 0.04, "square", 0.07],
    [1175, 0.06, 0.04, "square", 0.07],
    [1760, 0.12, 0.07, "square", 0.07],
  ],
  scroll: [[2093, 0, 0.018, "square", 0.05]],
  drop: [
    [1397, 0, 0.03, "square", 0.07],
    [1047, 0.03, 0.04, "triangle", 0.09],
  ],
  // Rainbow message: the receive figure plus a sparkling run on top.
  receiveRainbow: [
    [1568, 0, 0.07, "triangle", 0.15],
    [1175, 0.08, 0.1, "triangle", 0.15],
    [2093, 0.1, 0.05, "sine", 0.06],
    [2637, 0.15, 0.05, "sine", 0.06],
    [3136, 0.2, 0.05, "sine", 0.06],
    [4186, 0.25, 0.12, "sine", 0.05],
  ],
};

export function sfx(name: SoundName) {
  playNotes(SOUNDS[name]);
}

let physicalEnabled: boolean | undefined;
const physicalKey = "pictochat:hardware-feedback";
export function hardwareFeedbackEnabled() {
  if (physicalEnabled === undefined) {
    try { physicalEnabled = localStorage.getItem(physicalKey) !== "off"; } catch { physicalEnabled = true; }
  }
  return physicalEnabled;
}
export function setHardwareFeedback(enabled: boolean) {
  physicalEnabled = enabled;
  try { localStorage.setItem(physicalKey, enabled ? "on" : "off"); } catch { /* Session choice still applies. */ }
}
/** Unlock on the physical gesture so a later spring/seat sound can play in WebKit. */
export function primeHardwareAudio() {
  if (volume > 0 && hardwareFeedbackEnabled()) ensure();
}
function playNotes(notes: Note[]) {
  const ctx = ensure();
  if (!ctx || !master) return;
  const t0 = ctx.currentTime + 0.005;
  for (const [f, s, d, type = "square", g = 0.1] of notes) {
    const gn = ctx.createGain();
    gn.gain.setValueAtTime(0, t0 + s);
    gn.gain.linearRampToValueAtTime(g, t0 + s + 0.004);
    gn.gain.exponentialRampToValueAtTime(0.0001, t0 + s + d);
    let src: AudioScheduledSourceNode;
    if (type === "noise") {
      const n = ctx.createBufferSource();
      n.buffer = noise(ctx);
      // Random offset so rapid repeats don't sound like the same click.
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = f;
      bp.Q.value = 1.4;
      n.connect(bp).connect(gn);
      src = n;
      n.start(t0 + s, Math.random() * 0.4);
    } else {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f;
      o.connect(gn);
      src = o;
      o.start(t0 + s);
    }
    gn.connect(master);
    src.stop(t0 + s + d + 0.02);
  }
}

type Action = "button" | "power" | "hinge" | "cartridge" | "stylus";

// Original mechanical transients. Frequencies and envelopes are design choices in Hz and seconds.
const cues = {
  button:    { band: 2300, decay: 0.014, gain: 0.042, pulse: 6 },
  power:     { band: 1580, decay: 0.025, gain: 0.055, pulse: 9 },
  hinge:     { band: 840,  decay: 0.044, gain: 0.070, pulse: 12 },
  cartridge: { band: 1710, decay: 0.028, gain: 0.066, pulse: 10 },
  stylus:    { band: 3150, decay: 0.017, gain: 0.034, pulse: 5 },
};
const resonance: Record<ConsoleModel, number> = { phat: 0.83, lite: 1.06, dsi: 1, dsixl: 0.89 };

export function hardwareFeedback(model: ConsoleModel, action: Action) {
  if (!hardwareFeedbackEnabled()) return;
  const { band, decay, gain, pulse } = cues[action];
  if (getVolume() > 0) {
    const frequency = band * resonance[model];
    playNotes([[frequency, 0, decay, "noise", gain], [frequency * 0.20, 0, decay * 0.85, "sine", gain * 0.46]]);
  }
  if (typeof navigator.vibrate === "function" && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    try { navigator.vibrate(pulse); } catch { /* Embedded browsers can deny vibration. */ }
  }
}
