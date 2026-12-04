export const GRAPHICS_KEY = "dualscreen:graphics";
export const PRESETS = ["auto", "high", "medium", "low"] as const;
export type Preset = typeof PRESETS[number];
export type Quality = Exclude<Preset, "auto">;

export const OPTIONS = {
  detail: ["final", "low"],
  shadows: ["dynamic", "contact", "off"],
  dpr: [1, 1.5, 2],
  reflections: [64, 128, 256],
  anisotropy: [1, 2, 4, 8],
  antialias: [true, false],
  fps: [30, 60],
  physics: ["full", "balanced", "simple"],
} as const;
export type Graphics = { -readonly [K in keyof typeof OPTIONS]: typeof OPTIONS[K][number] };
export interface Preferences {
  preset: Preset;
  overrides: Partial<Graphics>;
}
export const PROFILES: Record<Quality, Graphics> = {
  high: { detail: "final", shadows: "dynamic", dpr: 2, reflections: 256, anisotropy: 8, antialias: true, fps: 60, physics: "full" },
  medium: { detail: "final", shadows: "contact", dpr: 1.5, reflections: 128, anisotropy: 4, antialias: true, fps: 60, physics: "balanced" },
  low: { detail: "low", shadows: "off", dpr: 1, reflections: 64, anisotropy: 1, antialias: false, fps: 30, physics: "simple" },
};

export function readPreferences(value: unknown): Preferences {
  const prefs = value as Partial<Preferences> | null;
  const overrides = Object.fromEntries(Object.entries(prefs?.overrides ?? {}).filter(([key, item]) =>
    Object.hasOwn(OPTIONS, key) && (OPTIONS[key as keyof Graphics] as readonly unknown[]).includes(item)));
  return { preset: PRESETS.includes(prefs?.preset as Preset) ? prefs!.preset! : "auto", overrides };
}

export interface DeviceHints {
  deviceMemory?: number;
  connection?: { saveData?: boolean };
}
export function initialQuality(hints: DeviceHints, gpuTier?: number): Quality {
  if (hints.connection?.saveData || (hints.deviceMemory ?? Infinity) <= 2 || (gpuTier ?? 3) <= 1) return "low";
  if ((hints.deviceMemory ?? Infinity) <= 4 || gpuTier === 2) return "medium";
  return "high";
}

// Require consecutive busy windows. A one-off compile, tab switch or idle gap cannot change quality.
export function frameGovernor() {
  let elapsed = 0, count = 0, slow = 0, fast = 0, changedAt = -Infinity;
  return (now: number, interval: number, current: Quality, ceiling: Quality): Quality => {
    if (interval <= 0 || interval >= 1000) {
      elapsed = count = slow = fast = 0;
      return current;
    }
    elapsed += interval;
    count++;
    if (elapsed < 1000) return current;
    const mean = elapsed / count;
    slow = mean > 26 ? slow + 1 : 0;
    fast = mean < 18 ? fast + 1 : 0;
    elapsed = count = 0;
    if (now - changedAt < 30_000) return current;
    const qualities: Quality[] = ["low", "medium", "high"];
    const index = qualities.indexOf(current);
    const next = slow >= 6 ? qualities[Math.max(0, index - 1)]
      : fast >= 20 ? qualities[Math.min(qualities.indexOf(ceiling), index + 1)] : current;
    if (next !== current) { slow = fast = 0; changedAt = now; }
    return next;
  };
}
