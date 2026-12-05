import { HARDWARE_FEEDBACK_KEY } from "../device/keys";
import { getVolume, playNotes, unlockAudio } from "../os/sound";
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
/** Unlock on the physical gesture so a later spring/seat sound can play in WebKit. */
export function primeHardwareAudio() {
  if (getVolume() > 0 && hardwareFeedbackEnabled()) unlockAudio();
}
type Action = "button" | "power" | "hinge" | "cartridge" | "cartridgePress" | "cartridgeEject" | "stylus";

// Original mechanical transients. Frequencies and envelopes are design choices in Hz and seconds.
const cues = {
  button:    { band: 2300, decay: 0.014, gain: 0.042, pulse: 6 },
  power:     { band: 1580, decay: 0.025, gain: 0.055, pulse: 9 },
  hinge:     { band: 840,  decay: 0.044, gain: 0.070, pulse: 12 },
  cartridge: { band: 1710, decay: 0.028, gain: 0.066, pulse: 10 },
  cartridgePress: { band: 1160, decay: 0.014, gain: 0.040, pulse: 6 },
  cartridgeEject: { band: 2010, decay: 0.023, gain: 0.060, pulse: 9 },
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
