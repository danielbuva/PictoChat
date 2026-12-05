import { duration } from "../motion/tokens";
import type { SoundName } from "./types";

let ac: AudioContext | null = null;
let master: GainNode | null = null;
let volume = 0.5;
const audioListeners = new Set<() => void>();
const gestures = ["pointerdown", "pointerup", "touchend", "keydown", "click"] as const;
let gestureTime = -Infinity;
let pendingCue: readonly Note[] | undefined;

export function getAudioContext() {
  return ac?.state === "closed" ? null : ac;
}

export function audioRunning() {
  return ac?.state === "running";
}

export function onAudioState(fn: () => void) {
  audioListeners.add(fn);
  return () => audioListeners.delete(fn);
}

function audioStateChanged() {
  if (audioRunning() && pendingCue) {
    const notes = pendingCue;
    pendingCue = undefined;
    if (performance.now() - gestureTime < duration.short) playNotes(notes);
  }
  for (const listener of audioListeners) listener();
}

export function unlockAudio(event: Event) {
  if (!event.isTrusted || audioRunning() || (event as KeyboardEvent).key === "Tab") return;
  const now = performance.now();
  if (now - gestureTime >= duration.short) pendingCue = undefined;
  gestureTime = now;
  // Classify Web Audio as playback on browsers that expose AudioSession, so
  // iOS routes it with media volume even when its ringer switch is silent.
  try {
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (session) session.type = "playback";
  } catch { /* Audio still works in the default session. */ }
  try {
    if (!getAudioContext()) {
      const ctx = new AudioContext();
      const output = ctx.createGain();
      output.gain.value = volume;
      output.connect(ctx.destination);
      ctx.onstatechange = audioStateChanged;
      ac = ctx;
      master = output;
    }
    // A non-mouse pointer may need its release before activation. Retry on
    // the next gesture even if this resume request is still pending.
    if (audioRunning()) audioStateChanged();
    else void ac?.resume().catch(() => {});
  } catch {
    // Browsers or embedded pages can disable Web Audio.
  }
}

export function installAudioUnlock() {
  const onGesture = (event: Event) => {
    // Let the dedicated control complete activation through its own click.
    if (!(event.target as Element | null)?.closest?.(".sound-unlock")) unlockAudio(event);
  };
  const controller = new AbortController();
  const options = { capture: true, passive: true, signal: controller.signal };
  for (const type of gestures) window.addEventListener(type, onGesture, options);
  return () => controller.abort();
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
export type Note = readonly [freq: number, durationMs: number, startMs?: number, type?: OscillatorType | "noise", gain?: number];

let noiseBuf: AudioBuffer | null = null;
function noise(ctx: AudioContext) {
  if (!noiseBuf) {
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate / 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return noiseBuf;
}

// A brisk articulated figure ends on a soft, slightly longer bell tone.
function phrase(step: number, ...pitches: number[]): Note[] {
  return pitches.map((pitch, i) => i === pitches.length - 1
    ? [pitch, step * 1.5, i * step, "sine"]
    : [pitch, step, i * step]);
}

const receive = phrase(59, 1320, 990);

// Quick triangle blips for navigation, with softer bell partials for longer cues.
const SOUNDS: Record<SoundName, readonly Note[]> = {
  tap: [[1220, 32]],
  key: [[1510, 24]],
  pen: [[2030, 14, 0, "sine"]],
  cursor: [[925, 24]],
  select: phrase(35, 840, 1210),
  back: phrase(30, 960, 640),
  open: phrase(45, 730, 1160),
  close: phrase(33, 1080, 710),
  send: phrase(48, 760, 1040, 1460),
  receive,
  join: phrase(55, 620, 1070),
  leave: phrase(58, 990, 560),
  error: phrase(73, 315, 237),
  boot: [
    [615, 140, 0, "sine"], [818, 170, 88], [1227, 290, 170, "sine", 0.19],
    [2518, 165, 176, "sine", 0.039],
  ],
  powerOff: phrase(65, 1090, 785, 490),
  wake: phrase(42, 1010, 1550),
  lidSleep: phrase(38, 865, 575),
  alarm: [[1400, 80], [1880, 80, 105], [1400, 80, 250], [1880, 120, 355]],
  brightness: [[1640, 42]],

  // PictureChat textures and room notifications.
  enter: phrase(75, 510, 751, 1020, 1510),
  birthday: [[980, 70, 300], [1220, 70, 365], [1520, 70, 430], [2060, 220, 495, "sine"]],
  scribble: [[2940, 30, 0, "noise", 0.105]],
  erase: [[850, 43, 0, "noise"]],
  clear: [[1740, 120, 0, "noise"], [670, 112, 44, "noise"]],
  copy: phrase(43, 1120, 1120, 1600),
  scroll: [[1840, 18]],
  drop: phrase(24, 1240, 920),
  receiveRainbow: [
    ...receive, [2010, 54, 108, "sine", 0.067],
    [3310, 99, 154, "sine", 0.051],
  ],
};

export function sfx(name: SoundName) {
  playNotes(SOUNDS[name]);
}

export function playNotes(notes: readonly Note[]) {
  if (!ac || !master || volume === 0) return;
  if (!audioRunning()) {
    // Keep the immediate input cue if the first resume completes a frame late.
    if (performance.now() - gestureTime < duration.short) pendingCue = notes;
    return;
  }
  const ctx = ac;
  const t0 = ctx.currentTime + 0.005;
  for (const [f, length, offset = 0, type = "triangle", g = length <= 24 ? 0.08 : 0.13] of notes) {
    const s = offset / 1000;
    const d = length / 1000;
    const gn = ctx.createGain();
    gn.gain.setValueAtTime(0, t0 + s);
    gn.gain.linearRampToValueAtTime(g, t0 + s + (type === "noise" ? 0.001 : 0.0025));
    gn.gain.exponentialRampToValueAtTime(0.0001, t0 + s + d);
    let src: AudioScheduledSourceNode;
    if (type === "noise") {
      const n = ctx.createBufferSource();
      const buffer = noise(ctx);
      n.buffer = buffer;
      // Random offset so rapid repeats don't sound like the same click.
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = f;
      bp.Q.value = 1.4;
      n.connect(bp).connect(gn);
      src = n;
      n.start(t0 + s, Math.random() * (buffer.duration - d));
    } else {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f;
      o.connect(gn);
      src = o;
      o.start(t0 + s);
    }
    gn.connect(master);
    src.onended = () => gn.disconnect();
    src.stop(t0 + s + d);
  }
}
