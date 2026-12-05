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
// Original mechanical transients. Frequencies and envelopes are design choices in Hz and seconds.
const cues = {
  button:    { band: 2300, decay: 0.014, gain: 0.042, pulse: 6 },
  power:     { band: 1580, decay: 0.025, gain: 0.055, pulse: 9 },
  hinge:     { band: 840,  decay: 0.044, gain: 0.070, pulse: 12 },
  cartridge: { band: 1710, decay: 0.028, gain: 0.066, pulse: 10 },
  stylus:    { band: 3150, decay: 0.017, gain: 0.034, pulse: 5 },
  // Temporary shared-contract cues until the dedicated audio branch lands.
  buttonUp:  { band: 1800, decay: 0.013, gain: 0.023, pulse: 0 },
  powerOff:  { band: 1240, decay: 0.029, gain: 0.047, pulse: 9 },
  lidOpen:   { band: 1070, decay: 0.027, gain: 0.052, pulse: 12 },
  lidClose:  { band: 840,  decay: 0.044, gain: 0.070, pulse: 12 },
  stylusOut: { band: 2860, decay: 0.022, gain: 0.035, pulse: 5 },
  stylusIn:  { band: 3150, decay: 0.016, gain: 0.038, pulse: 5 },
  stylusTap: { band: 2580, decay: 0.012, gain: 0.030, pulse: 0 },
};
const resonance: Record<ConsoleModel, number> = { phat: 0.83, lite: 1.06, dsi: 1, dsixl: 0.89 };

export function hardwareFeedback(model: ConsoleModel, action: keyof typeof cues) {
  if (!hardwareFeedbackEnabled()) return;
  const { band, decay, gain, pulse } = cues[action];
  if (getVolume() > 0) {
    const frequency = band * resonance[model];
    playNotes([[frequency, 0, decay, "noise", gain], [frequency * 0.20, 0, decay * 0.85, "sine", gain * 0.46]]);
  }
  if (pulse && typeof navigator.vibrate === "function" && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    try { navigator.vibrate(pulse); } catch { /* Embedded browsers can deny vibration. */ }
  }
}
