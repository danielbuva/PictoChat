import { HARDWARE_FEEDBACK_KEY } from "../device/keys";
import { playNotes, type Note } from "../os/sound";
import type { Button } from "../os/types";
import type { ConsoleModel } from "../store/profile";

let physicalEnabled: boolean | undefined;
export function hardwareFeedbackEnabled() {
  if (physicalEnabled === undefined) {
    try { physicalEnabled = localStorage.getItem(HARDWARE_FEEDBACK_KEY) !== "off"; } catch { physicalEnabled = true; }
  }
  return physicalEnabled;
}
export function setHardwareFeedback(enabled: boolean) {
  physicalEnabled = enabled;
  try { localStorage.setItem(HARDWARE_FEEDBACK_KEY, enabled ? "on" : "off"); } catch { /* Session choice still applies. */ }
}

// Layer filtered plastic clicks with small cabinet resonances. Offsets and
// decay times in milliseconds let the latch and the part landing read separately.
const cues = {
  powerSlide: { pulse: 9, notes: [[1050, 22, 0, "noise", 0.105], [2320, 15, 12, "noise", 0.19], [365, 28, 12, "sine", 0.065]] },
  lidOpen: { pulse: 12, notes: [[2580, 14, 0, "noise", 0.20], [680, 22, 1, "triangle", 0.065]] },
  lidClose: { pulse: 12, notes: [
    [1080, 28, 0, "noise", 0.26], [224, 54, 0, "sine", 0.12],
    [465, 27, 2, "triangle", 0.065], [2070, 17, 4, "noise", 0.14],
  ] },
  cartridge: { pulse: 10, notes: [
    [2280, 20, 0, "noise", 0.16], [1710, 30, 32, "noise", 0.23], [380, 34, 32, "sine", 0.074],
  ] },
  cartridgePress: { pulse: 6, notes: [[1360, 18, 0, "noise", 0.13], [390, 20, 0, "sine", 0.05]] },
  cartridgeEject: { pulse: 10, notes: [
    [1830, 17, 0, "noise", 0.14], [915, 32, 24, "noise", 0.21],
    [298, 66, 24, "triangle", 0.095], [447, 41, 29, "sine", 0.039],
  ] },
  stylusOut: { pulse: 5, notes: [[2860, 22, 0, "noise", 0.12], [1575, 19, 17, "noise", 0.095]] },
  stylusIn: { pulse: 5, notes: [[3150, 16, 0, "noise", 0.14], [595, 20, 0, "sine", 0.039]] },
  stylusTap: { pulse: 0, notes: [[2580, 12, 0, "noise", 0.10], [740, 13, 0, "sine", 0.027]] },
} satisfies Record<string, { pulse: number; notes: readonly Note[] }>;
const resonance: Record<ConsoleModel, number> = { phat: 0.83, lite: 1.06, dsi: 1, dsixl: 0.89 };

function vibrate(pulse: number) {
  if (pulse && hardwareFeedbackEnabled() && typeof navigator.vibrate === "function" &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    try { navigator.vibrate(pulse); } catch { /* Embedded browsers can deny vibration. */ }
  }
}

function playPhysical(model: ConsoleModel, notes: readonly Note[], pitch = 1, level = 1, brightness = 1) {
  playNotes(notes.map(([freq, decay, start, type, gain]): Note =>
    [freq * resonance[model] * pitch * (type === "noise" ? brightness : 1), decay, start, type, (gain ?? 0.08) * level]));
}

export function lidImpactResponse(speed: number) {
  // A light contact is audible, and a fast flick tops out without clipping.
  const force = Math.sqrt(Math.max(0, Math.min(1, speed / 4)));
  return { level: 0.27 + 0.73 * force, brightness: 0.72 + 0.48 * force };
}

type ImpactCue = "lidOpen" | "lidClose";
export function hardwareFeedback(model: ConsoleModel, action: Exclude<keyof typeof cues, ImpactCue>): void;
export function hardwareFeedback(model: ConsoleModel, action: ImpactCue, speed: number): void;
export function hardwareFeedback(model: ConsoleModel, action: keyof typeof cues, speed?: number) {
  const cue = cues[action];
  const response = speed === undefined ? undefined : lidImpactResponse(speed);
  playPhysical(model, cue.notes, 1, response?.level, response?.brightness);
  vibrate(cue.pulse);
}

// Short noise transients are the contact. The lower notes are the cap and case ringing.
const voices = {
  rocker: [
    [[2820, 12, 0, "noise", 0.19], [545, 18, 0, "triangle", 0.057]],
    [[1930, 13, 0, "noise", 0.10], [620, 14, 0, "sine", 0.028]],
  ],
  dome: [
    [[1460, 21, 0, "noise", 0.14], [334, 29, 0, "sine", 0.073]],
    [[1120, 16, 0, "noise", 0.076], [427, 19, 0, "sine", 0.034]],
  ],
  membrane: [
    [[1030, 15, 0, "noise", 0.094], [495, 17, 0, "sine", 0.032]],
    [[810, 13, 0, "noise", 0.055], [527, 13, 0, "sine", 0.019]],
  ],
  shoulder: [
    [[2130, 15, 0, "noise", 0.18], [850, 27, 3, "noise", 0.085], [254, 38, 2, "triangle", 0.062]],
    [[1700, 13, 0, "noise", 0.12], [290, 25, 1, "triangle", 0.044]],
  ],
  power: [
    [[1750, 18, 0, "noise", 0.166], [390, 26, 1, "triangle", 0.052]],
    [[1370, 15, 0, "noise", 0.095], [477, 16, 0, "sine", 0.03]],
  ],
  volumeRocker: [
    [[2210, 12, 0, "noise", 0.12], [713, 17, 0, "sine", 0.029]],
    [[1690, 12, 0, "noise", 0.085], [810, 13, 0, "sine", 0.024]],
  ],
  volumeSlider: [
    [[1230, 26, 0, "noise", 0.09], [285, 24, 0, "sine", 0.035]],
    [[1550, 15, 0, "noise", 0.072], [348, 18, 0, "sine", 0.025]],
  ],
} satisfies Record<string, [readonly Note[], readonly Note[]]>;

export type HardwareControl = "power-button" | "volume-up" | "volume-down" | "volume-slider";
const controls = {
  UP: ["rocker", 1], DOWN: ["rocker", 0.93], LEFT: ["rocker", 0.97], RIGHT: ["rocker", 1.07],
  A: ["dome", 1], B: ["dome", 0.88], X: ["dome", 1.14], Y: ["dome", 1.06],
  START: ["membrane", 1], SELECT: ["membrane", 1.11],
  L: ["shoulder", 0.95], R: ["shoulder", 1.06],
  "power-button": ["power", 1], "volume-up": ["volumeRocker", 1.04],
  "volume-down": ["volumeRocker", 0.93], "volume-slider": ["volumeSlider", 1],
} satisfies Record<Button | HardwareControl, [keyof typeof voices, number]>;

export function controlFeedback(model: ConsoleModel, control: Button | HardwareControl, down: boolean) {
  const [voice, pitch] = controls[control];
  playPhysical(model, voices[voice][down ? 0 : 1], pitch * (0.975 + Math.random() * 0.05), 0.95 + Math.random() * 0.1);
  if (down) vibrate(voice === "power" ? 9 : voice === "volumeSlider" ? 0 : 6);
}
