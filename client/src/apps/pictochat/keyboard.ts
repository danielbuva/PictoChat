/**
 * On-screen keyboard layouts. Geometry is in keyboard-local logical pixels.
 * Layout width: 196px, 5 rows of 19px.
 */
export type KeyboardMode = "roman" | "accent" | "symbol" | "emoji";

export interface Key {
  key: string;
  label?: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

const ROW_H = 19;
const UNIT = 16;

type RowSpec = (string | [string, number, string?])[];

function build(rows: RowSpec[], indents: number[] = []): Key[] {
  const keys: Key[] = [];
  rows.forEach((row, r) => {
    let x = indents[r] ?? 0;
    for (const item of row) {
      const [key, units, label] = typeof item === "string" ? [item, 1, undefined] : item;
      const w = Math.round(units * UNIT);
      keys.push({ key, label, x, y: r * ROW_H, w, h: ROW_H });
      x += w;
    }
  });
  return keys;
}

const split = (s: string) => Array.from(s);

const romanLower = build([
  [...split("1234567890-="), ],
  [...split("qwertyuiop"), ["⌫", 2]],
  [["CAPS", 1.5, "⇪"], ...split("asdfghjkl"), ["↵", 1.5]],
  [["⇧", 1.5], ...split("zxcvbnm,./")],
  [...split(";'"), ["SPACE", 6, "space"], ...split("[]")],
], [0, 0, 0, 0, 16]);

const romanUpper = build([
  [...split("!@#$%^&*()_+")],
  [...split("QWERTYUIOP"), ["⌫", 2]],
  [["CAPS", 1.5, "⇪"], ...split("ASDFGHJKL"), ["↵", 1.5]],
  [["⇧", 1.5], ...split("ZXCVBNM<>?")],
  [...split(':"'), ["SPACE", 6, "space"], ...split("{}")],
], [0, 0, 0, 0, 16]);

const accent = build([
  [...split("àáâäèéêëìíîï")],
  [...split("òóôöœùúûüç"), ["⌫", 2]],
  [["CAPS", 1.5, "⇪"], ...split("ñßÀÁÂÄÈÉÊ"), ["↵", 1.5]],
  [["⇧", 1.5], ...split("ËÌÍÎÏÒÓÔÖ")],
  [...split("Œ¡"), ["SPACE", 6, "space"], ...split("¿Ç")],
], [0, 0, 0, 0, 16]);

const symbol = build([
  [...split("!?&\"'~:;@~_")],
  [...split("+-×÷=→←↑↓%"), ["⌫", 2]],
  [...split("「」()<>{}•…"), ["↵", 2]],
  [...split("♂♀♪☆○◇□△▽")],
  [...split("#$*"), ["SPACE", 6, "space"], ...split("¥/")],
], [0, 0, 8, 8, 16]);

const emoji = build([
  [...split("☺☻☹★☆♠♣♥♦●")],
  [...split("✉☎♨☀☁☂☃⚡✿"), ["⌫", 2]],
  [...split("①②③④⑤⑥⑦⑧⑨"), ["↵", 2]],
  [...split("▲►▼◄■□◆◇")],
  [...split("♫♪"), ["SPACE", 6, "space"], ...split("✓✗")],
], [0, 0, 0, 8, 16]);

export const KEYBOARDS: Record<KeyboardMode, { keys(shift: boolean): Key[] }> = {
  roman: { keys: (s) => (s ? romanUpper : romanLower) },
  accent: { keys: () => accent },
  symbol: { keys: () => symbol },
  emoji: { keys: () => emoji },
};

export function keyAt(mode: KeyboardMode, x: number, y: number, shift: boolean): string | null {
  for (const k of KEYBOARDS[mode].keys(shift)) if (x >= k.x && y >= k.y && x < k.x + k.w && y < k.y + k.h) return k.key;
  return null;
}
