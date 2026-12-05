import { HARDWARE_FEEDBACK_KEY } from "../device/keys";
import { playNotes, type Note } from "../os/sound";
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
  button: { pulse: 6, notes: [[2300, 14, 0, "noise", 0.16], [430, 21, 0, "sine", 0.045]] },
  buttonUp: { pulse: 0, notes: [[1800, 13, 0, "noise", 0.088], [510, 14, 0, "sine", 0.029]] },
  power: { pulse: 9, notes: [[1580, 25, 0, "noise", 0.19], [345, 32, 2, "sine", 0.059]] },
  powerOff: { pulse: 9, notes: [[1240, 29, 0, "noise", 0.17], [268, 41, 0, "sine", 0.065]] },
  lidOpen: { pulse: 12, notes: [[1070, 27, 0, "noise", 0.17], [292, 35, 0, "sine", 0.051]] },
  lidClose: { pulse: 12, notes: [
    [840, 45, 0, "noise", 0.225], [224, 58, 0, "sine", 0.091], [465, 25, 2, "sine", 0.046],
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

export function hardwareFeedback(model: ConsoleModel, action: keyof typeof cues | "hinge" | "stylus") {
  const cue = cues[action === "hinge" ? "lidClose" : action === "stylus" ? "stylusIn" : action];
  playNotes(cue.notes.map(([freq, decay, start, type, gain]): Note =>
    [freq * resonance[model], decay, start, type, gain]));
  if (cue.pulse && hardwareFeedbackEnabled() && typeof navigator.vibrate === "function" &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    try { navigator.vibrate(cue.pulse); } catch { /* Embedded browsers can deny vibration. */ }
  }
}
