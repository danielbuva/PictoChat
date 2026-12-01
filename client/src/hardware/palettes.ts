/** Shell colour variants (descriptive names, approximate colours). */
export interface ShellPalette {
  name: string;
  shell: string;
  buttons: string;
  /** 0 = plain gloss plastic; >0 for pearlescent/metallic finishes. */
  metalness?: number;
}

export const SHELLS: Record<string, ShellPalette> = {
  "polar-white": { name: "Polar White", shell: "#f4f4f1", buttons: "#2b2b2b" },
  "jet-black": { name: "Jet Black", shell: "#141416", buttons: "#2b2b2b" },
  "ice-blue": { name: "Ice Blue", shell: "#a9d3ea", buttons: "#2b2b2b" },
  "coral-pink": { name: "Coral Pink", shell: "#f3a7b8", buttons: "#2b2b2b" },
  "enamel-navy": { name: "Enamel Navy", shell: "#1f2b4d", buttons: "#2b2b2b" },
  "crimson-red": { name: "Crimson / Black", shell: "#b3122a", buttons: "#1a1a1a" },
  "metallic-rose": { name: "Metallic Rose", shell: "#d9a3a0", buttons: "#2b2b2b", metalness: 0.45 },
  "green-lime": { name: "Lime Green", shell: "#b8dc5a", buttons: "#2b2b2b" },
};
