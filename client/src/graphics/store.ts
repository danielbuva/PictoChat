import { create } from "zustand";
import { GRAPHICS_KEY, initialQuality, PROFILES, readPreferences, type DeviceHints, type Graphics, type Preferences, type Quality } from "./policy";

function read() {
  if (typeof window === "undefined") return readPreferences(null);
  try { return readPreferences(JSON.parse(localStorage.getItem(GRAPHICS_KEY) ?? "null")); }
  catch { return readPreferences(null); }
}
const hints: DeviceHints = typeof navigator === "undefined" ? {} : navigator as DeviceHints;
const ceiling = initialQuality(hints);
function resolve(prefs: Preferences, automatic: Quality): Graphics {
  return { ...PROFILES[prefs.preset === "auto" ? automatic : prefs.preset], ...prefs.overrides };
}
const prefs = read();
export const useGraphics = create(() => ({
  prefs, automatic: ceiling, ceiling, effective: resolve(prefs, ceiling),
}));

export function saveGraphics(prefs: Preferences) {
  const { automatic } = useGraphics.getState();
  try { localStorage.setItem(GRAPHICS_KEY, JSON.stringify(prefs)); } catch { /* Private storage can be full. */ }
  useGraphics.setState({ prefs, effective: resolve(prefs, automatic) });
}
export function setAutomatic(automatic: Quality, ceiling = useGraphics.getState().ceiling) {
  const { prefs } = useGraphics.getState();
  useGraphics.setState({ automatic, ceiling, ...(prefs.preset === "auto" && { effective: resolve(prefs, automatic) }) });
}
let gpuTier: 0 | 1 | 2 | 3 | undefined;
export function detectedGpuTier() { return gpuTier; }

export function applyGpuTier(tier: number) {
  if (tier === 0 || tier === 1 || tier === 2 || tier === 3) gpuTier = tier;
  const next = initialQuality(hints, tier);
  const { automatic, ceiling } = useGraphics.getState();
  if (next !== ceiling) setAutomatic(automatic === "low" || (automatic === "medium" && next === "high") ? automatic : next, next);
}
