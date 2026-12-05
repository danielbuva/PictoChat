import type { ConsoleModel } from "../store/profile";

/** Shell colour variants (descriptive names, approximate colours). */
export interface ShellPalette {
  name: string;
  shell: string;
  buttons: string;
  /** 0 = plain gloss plastic; >0 for pearlescent/metallic finishes. */
  metalness?: number;
  /** The inner body and lower shell for two-tone finishes. */
  inner?: string;
  /** The original DS's lower shell, a separate (usually dark) moulding. */
  lower?: string;
}

export const SHELLS: Record<string, ShellPalette> = {
  "polar-white": { name: "Polar White", shell: "#f4f4f1", buttons: "#e9e9e4" },
  "jet-black": { name: "Jet Black", shell: "#141416", buttons: "#2b2b2b" },
  "ice-blue": { name: "Ice Blue", shell: "#a9d3ea", buttons: "#a2cbe0" },
  "coral-pink": { name: "Coral Pink", shell: "#f3a7b8", buttons: "#eba0b1" },
  "enamel-navy": { name: "Enamel Navy", shell: "#1f2b4d", inner: "#151517", buttons: "#1d1d20" },
  "crimson-red": { name: "Crimson / Black", shell: "#b3122a", inner: "#151517", buttons: "#1a1a1a" },
  "metallic-rose": { name: "Metallic Rose", shell: "#d9a3a0", buttons: "#d29c99", metalness: 0.45 },
  "green-lime": { name: "Lime Green", shell: "#b8dc5a", buttons: "#b0d455" },
};

export const MODEL_NAMES: Record<ConsoleModel, string> = {
  lite: "DualScreen Lite",
  phat: "DualScreen",
  dsi: "DualScreen Camera",
  dsixl: "DualScreen Camera XL",
};

export const MODEL_SHELLS: Record<ConsoleModel, Record<string, ShellPalette>> = {
  lite: SHELLS,
  phat: {
    "platinum-silver": { name: "Platinum Silver", shell: "#a7a9af", inner: "#a7a9af", lower: "#2a2b30", buttons: "#27272b", metalness: 0.26 },
    "electric-blue": { name: "Electric Blue", shell: "#2451a1", inner: "#26292e", lower: "#202227", buttons: "#202227", metalness: 0.14 },
    "graphite-black": { name: "Graphite Black", shell: "#22242a", buttons: "#292b30" },
    "pure-white": { name: "Pure White", shell: "#e3e3df", buttons: "#c1c1be" },
    "candy-pink": { name: "Candy Pink", shell: "#edb9ca", inner: "#eab1c3", buttons: "#ccc5c8" },
  },
  dsi: {
    "matte-black": { name: "Black", shell: "#26252a", buttons: "#222126" },
    "matte-white": { name: "White", shell: "#e9e8e4", buttons: "#d9d8d4" },
    "light-blue": { name: "Light Blue", shell: "#43a8d0", buttons: "#359ac6" },
    pink: { name: "Pink", shell: "#e869a9", buttons: "#d45294" },
    "lime-green": { name: "Lime Green", shell: "#a5bd3b", buttons: "#99b22e" },
    "metallic-blue": { name: "Metallic Blue", shell: "#2b4e7e", buttons: "#25456d", metalness: 0.25 },
  },
  dsixl: {
    burgundy: { name: "Burgundy", shell: "#651c2b", inner: "#29252a", buttons: "#272329" },
    bronze: { name: "Bronze", shell: "#4a3730", inner: "#312c29", buttons: "#302926" },
    "natural-white": { name: "Natural White", shell: "#e9e5d9", inner: "#ddd8cc", buttons: "#d4cfc4" },
    blue: { name: "Blue", shell: "#168db5", inner: "#24262a", buttons: "#24262a" },
    yellow: { name: "Yellow", shell: "#edd438", inner: "#29282a", buttons: "#272629" },
    green: { name: "Green", shell: "#7bae3e", inner: "#282927", buttons: "#262826" },
  },
};

export const DEFAULT_SHELL: Record<ConsoleModel, string> = {
  lite: "polar-white",
  phat: "platinum-silver",
  dsi: "matte-black",
  dsixl: "burgundy",
};

export function isCustomShell(value: unknown): value is `#${string}` {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
}

export function resolveShell(model: ConsoleModel, shell: string): ShellPalette {
  if (isCustomShell(shell)) return { name: `Custom ${shell}`, shell, buttons: MODEL_SHELLS[model][DEFAULT_SHELL[model]].buttons };
  return MODEL_SHELLS[model][isShellForModel(model, shell) ? shell : DEFAULT_SHELL[model]];
}

export function isShellForModel(model: ConsoleModel, shell: unknown): shell is string {
  return typeof shell === "string" && (Object.hasOwn(MODEL_SHELLS[model], shell) || isCustomShell(shell));
}
