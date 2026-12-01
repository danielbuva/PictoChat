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
  if (ac.state === "suspended") void ac.resume();
  return ac;
}

export function setVolume(v: number) {
  volume = Math.max(0, Math.min(1, v));
  if (master) master.gain.value = volume;
}
export function getVolume() {
  return volume;
}

type Note = [freq: number, start: number, dur: number, type?: OscillatorType, gain?: number];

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
};

export function sfx(name: SoundName) {
  const ctx = ensure();
  if (!ctx || !master) return;
  const t0 = ctx.currentTime + 0.005;
  for (const [f, s, d, type = "square", g = 0.1] of SOUNDS[name]) {
    const o = ctx.createOscillator();
    const gn = ctx.createGain();
    o.type = type;
    o.frequency.value = f;
    gn.gain.setValueAtTime(0, t0 + s);
    gn.gain.linearRampToValueAtTime(g, t0 + s + 0.004);
    gn.gain.exponentialRampToValueAtTime(0.0001, t0 + s + d);
    o.connect(gn).connect(master);
    o.start(t0 + s);
    o.stop(t0 + s + d + 0.02);
  }
}
