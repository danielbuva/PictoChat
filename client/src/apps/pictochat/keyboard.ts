/**
 * On-screen keyboard pages. Geometry is in keyboard-local logical pixels:
 * 5 rows of 20px, 16px key unit, 192px wide. Special keys share the same
 * positions on every page (backspace top-right, CAPS/ENTER on row 3, SHIFT
 * on row 4, SPACE on the bottom row) like the handheld's keyboard styles.
 *
 * Pages: "roman" (alphanumeric), "accent" (international), "symbol"
 * (stands in for the Japanese kana page), "emoji" (pictures).
 */
export type KeyboardMode = "roman" | "accent" | "symbol" | "emoji";
export const KEYBOARD_MODES: KeyboardMode[] = ["roman", "accent", "symbol", "emoji"];

/** Special key ids. Everything else is a character to type. */
export const K_BACK = "⌫";
export const K_ENTER = "↵";
export const K_SHIFT = "⇧";
export const K_CAPS = "CAPS";
export const K_SPACE = "SPACE";
export const SPECIAL_KEYS = new Set([K_BACK, K_ENTER, K_SHIFT, K_CAPS, K_SPACE]);

export interface Key {
  key: string;
  label?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  row: number;
}

export const KB_ROW_H = 20;
export const KB_W = 192;
export const KB_H = KB_ROW_H * 5;
const UNIT = 16;

type RowSpec = (string | [string, number, string?])[];

function build(rows: RowSpec[], indents: number[] = []): Key[] {
  const keys: Key[] = [];
  rows.forEach((row, r) => {
    let x = indents[r] ?? 0;
    for (const item of row) {
      const [key, units, label] = typeof item === "string" ? [item, 1, undefined] : item;
      const w = Math.round(units * UNIT);
      keys.push({ key, label, x, y: r * KB_ROW_H, w, h: KB_ROW_H, row: r });
      x += w;
    }
  });
  return keys;
}

const s = (str: string) => Array.from(str);
const BACK: [string, number, string] = [K_BACK, 2, "←"];
const CAPS: [string, number, string] = [K_CAPS, 1.5, "CAP"];
const ENTER: [string, number, string] = [K_ENTER, 1.5, "↵"];
const ENTER2: [string, number, string] = [K_ENTER, 2, "↵"];
const SHIFT: [string, number, string] = [K_SHIFT, 1.5, "⇧"];
const SPACE: [string, number, string] = [K_SPACE, 6, "SPACE"];

const romanLower = build(
  [
    s("1234567890-="),
    [...s("qwertyuiop"), BACK],
    [CAPS, ...s("asdfghjkl"), ENTER],
    [SHIFT, ...s("zxcvbnm,./")],
    [...s(";'"), SPACE, ...s("[]")],
  ],
  [0, 0, 0, 0, 16],
);

const romanUpper = build(
  [
    s("!@#$%^&*()_+"),
    [...s("QWERTYUIOP"), BACK],
    [CAPS, ...s("ASDFGHJKL"), ENTER],
    [SHIFT, ...s("ZXCVBNM<>?")],
    [...s(':"'), SPACE, ...s("{}")],
  ],
  [0, 0, 0, 0, 16],
);

const accentLower = build(
  [
    s("àáâäèéêëìíîï"),
    [...s("òóôöœùúûüç"), BACK],
    [CAPS, ...s("ñßåãõýÿ¡¿"), ENTER],
    [SHIFT, ...s(".,!?'\"-~•…")],
    [...s(";:"), SPACE, ...s("()")],
  ],
  [0, 0, 0, 0, 16],
);

const accentUpper = build(
  [
    s("ÀÁÂÄÈÉÊËÌÍÎÏ"),
    [...s("ÒÓÔÖŒÙÚÛÜÇ"), BACK],
    [CAPS, ...s("ÑÅÃÕÝ¥×÷°"), ENTER],
    [SHIFT, ...s(".,!?'\"-~•…")],
    [...s(";:"), SPACE, ...s("()")],
  ],
  [0, 0, 0, 0, 16],
);

const symbol = build(
  [
    s("!?&\"'~:;@_#%"),
    [...s("+-×÷=→←↑↓/"), BACK],
    [...s("「」()<>{}[]"), ENTER2],
    s("♂♀♪☆○◇□△▽•"),
    [...s("$¥*"), SPACE, ...s("…\\")],
  ],
  [0, 0, 0, 8, 0],
);

const emoji = build(
  [
    s("☺☻☹★☆♠♣♥♦●"),
    [...s("✉☎♨☀☁☂☃⚡✿"), BACK],
    [...s("①②③④⑤⑥⑦⑧⑨"), ENTER2],
    s("▲►▼◄■□◆◇♫♪"),
    [...s("✓✗"), SPACE, ...s("●○")],
  ],
  [16, 16, 8, 16, 16],
);

export const KEYBOARDS: Record<KeyboardMode, { shiftable: boolean; keys(shift: boolean): Key[] }> = {
  roman: { shiftable: true, keys: (sh) => (sh ? romanUpper : romanLower) },
  accent: { shiftable: true, keys: (sh) => (sh ? accentUpper : accentLower) },
  symbol: { shiftable: false, keys: () => symbol },
  emoji: { shiftable: false, keys: () => emoji },
};

export function keyAt(mode: KeyboardMode, x: number, y: number, shift: boolean): Key | null {
  for (const k of KEYBOARDS[mode].keys(shift)) if (x >= k.x && y >= k.y && x < k.x + k.w && y < k.y + k.h) return k;
  return null;
}

/**
 * +Control Pad navigation: move a key cursor (index into the page's key list)
 * one step in a direction; vertical moves pick the key whose centre is
 * horizontally closest on the neighbouring row.
 */
export function moveCursor(mode: KeyboardMode, shift: boolean, idx: number, dir: "UP" | "DOWN" | "LEFT" | "RIGHT"): number {
  const keys = KEYBOARDS[mode].keys(shift);
  const cur = keys[Math.max(0, Math.min(keys.length - 1, idx))];
  if (dir === "LEFT" || dir === "RIGHT") {
    const row = keys.filter((k) => k.row === cur.row);
    const i = row.indexOf(cur);
    const next = row[(i + (dir === "LEFT" ? row.length - 1 : 1)) % row.length];
    return keys.indexOf(next);
  }
  const targetRow = (cur.row + (dir === "UP" ? 4 : 1)) % 5;
  const cx = cur.x + cur.w / 2;
  let best = cur;
  let bestD = Infinity;
  for (const k of keys) {
    if (k.row !== targetRow) continue;
    const d = Math.abs(k.x + k.w / 2 - cx);
    if (d < bestD) {
      bestD = d;
      best = k;
    }
  }
  return keys.indexOf(best);
}
