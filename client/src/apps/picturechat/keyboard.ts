import { duration, ease } from "../../motion/tokens";
import { drawText, glyph } from "../../screens/font";
import { KB } from "./layout";
import { PAL, button, frame, label, rrect, type ButtonState } from "./ui";
import {
  KB_ROW_H,
  K_BACK, K_CAPS, K_DAKUTEN, K_ENTER, K_HANDAKUTEN,
  K_HIRAGANA, K_KATAKANA, K_SHIFT, K_SMALL, K_SPACE,
  SPECIAL_KEYS, type Key, type KeyboardMode,
} from "./keys";

export * from "./keys";

/**
 * On-screen keyboard pages. Geometry is in keyboard-local logical pixels:
 * 5 rows of 18px, 16px key unit, 192px wide.
 */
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
    [...s("qwertyuiop"), [K_BACK, 1.5, "←"]],
    [CAPS, ...s("asdfghjkl"), ENTER],
    [SHIFT, ...s("zxcvbnm,./")],
    [...s(";'"), SPACE, ...s("[]")],
  ],
  [0, 8, 0, 0, 16],
);

const romanUpper = build(
  [
    s("!@#$%^&*()_+"),
    [...s("QWERTYUIOP"), [K_BACK, 1.5, "←"]],
    [CAPS, ...s("ASDFGHJKL"), ENTER],
    [SHIFT, ...s("ZXCVBNM<>?")],
    [...s(':"'), SPACE, ...s("{}")],
  ],
  [0, 8, 0, 0, 16],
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

// Gojūon columns, with the script switches and transformations on the same keys
// in both scripts. Holes in the yōon column leave room for punctuation.
const kanaRows: RowSpec[] = [
  [[K_HIRAGANA, 1, "あ"], ...s("あかさたなはまやらわ"), [K_BACK, 1, "←"]],
  [[K_KATAKANA, 1, "ア"], ...s("いきしちにひみ「りを"), [K_ENTER, 1, "↵"]],
  [[K_DAKUTEN, 1, "゛"], ...s("うくすつぬふむゆるん"), "、"],
  [[K_HANDAKUTEN, 1, "゜"], ...s("えけせてねへめ」れー。")],
  [[K_SMALL, 1, "小"], ...s("おこそとのほもよろ"), [K_SPACE, 2, "␣"]],
];
const hiragana = build(kanaRows);
const katakana = hiragana.map((k) => {
  const cp = k.key.codePointAt(0)!;
  return cp >= 0x3041 && cp <= 0x3096 ? { ...k, key: String.fromCodePoint(cp + 0x60) } : k;
});

const kanaVariants = [
  "うゔぅ", "かが", "きぎ", "くぐ", "けげ", "こご", "さざ", "しじ", "すず", "せぜ", "そぞ",
  "ただ", "ちぢ", "つづっ", "てで", "とど", "はばぱ", "ひびぴ", "ふぶぷ", "へべぺ", "ほぼぽ",
  "あぁ", "いぃ", "えぇ", "おぉ", "やゃ", "ゆゅ", "よょ", "わゎ",
  "ウヴゥ", "カガヵ", "キギ", "クグ", "ケゲヶ", "コゴ", "サザ", "シジ", "スズ", "セゼ", "ソゾ",
  "タダ", "チヂ", "ツヅッ", "テデ", "トド", "ハバパ", "ヒビピ", "フブプ", "ヘベペ", "ホボポ",
  "アァ", "イィ", "エェ", "オォ", "ヤャ", "ユュ", "ヨョ", "ワヮ",
];

/** Convert the last kana, or cycle its available variants for the X button. */
export function convertKana(ch: string, modifier?: typeof K_DAKUTEN | typeof K_HANDAKUTEN | typeof K_SMALL): string {
  if (!ch) return ch;
  const variants = kanaVariants.find((group) => group.includes(ch));
  if (!variants) return ch;
  if (modifier === undefined) return variants[(variants.indexOf(ch) + 1) % variants.length];
  const mark = modifier === K_DAKUTEN ? "\u3099" : "\u309a";
  const small = "ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ";
  const next = s(variants).find((variant) =>
    modifier === K_SMALL ? small.includes(variant) : variant.normalize("NFD").endsWith(mark),
  );
  return next === ch ? variants[0] : next ?? ch;
}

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
  kana: { shiftable: false, keys: (kata) => (kata ? katakana : hiragana) },
  symbol: { shiftable: false, keys: () => symbol },
  emoji: { shiftable: false, keys: () => emoji },
};

export function keyAt(mode: KeyboardMode, x: number, y: number, shift: boolean): Key | null {
  for (const k of KEYBOARDS[mode].keys(shift)) if (x >= k.x && y >= k.y && x < k.x + k.w && y < k.y + k.h) return k;
  return null;
}

/** Map a browser key to the current page and the slot to acknowledge on the LCD. */
export function physicalKey(mode: KeyboardMode, shifted: boolean, ch: string): Key | undefined {
  const keys = KEYBOARDS[mode].keys(shifted);
  const command = ch === "\b" ? K_BACK : ch === "\n" ? K_ENTER : ch === " " ? K_SPACE : undefined;
  if (command) return keys.find((k) => k.key === command);
  if (SPECIAL_KEYS.has(ch)) return;
  const exact = keys.find((k) => k.key === ch);
  if (exact || !KEYBOARDS[mode].shiftable) return exact;
  // A browser can deliver an already-shifted character (for example via a
  // dead key). Both layers occupy the same slots on these pages.
  const alternate = KEYBOARDS[mode].keys(!shifted).findIndex((k) => k.key === ch);
  return alternate < 0 ? undefined : shifted ? keys[alternate] : KEYBOARDS[mode].keys(true)[alternate];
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

export type DraggedKey = { key: Key; x: number; y: number; out: boolean };

interface KeyAppearance {
  shift: boolean;
  caps: boolean;
  katakana: boolean;
  drag: DraggedKey | null;
  cursor: number | null;
  down: ReadonlyMap<number, number>;
  returning: { key: Key; start: number } | null;
}

export function drawKeys(c: CanvasRenderingContext2D, keys: Key[], state: KeyAppearance, now: number) {
  keys.forEach((k, i) => {
    const x = KB.x + k.x;
    const y = KB.y + k.y;
    const here = (key: Key | undefined) => key?.x === k.x && key.y === k.y;
    const dragging = here(state.drag?.key);
    if (dragging && state.drag?.out) {
      c.fillStyle = PAL.panel;
      c.fillRect(x, y + 1, k.w - 1, k.h - 2);
      return;
    }
    const down = dragging || state.down.has(k.y * KB.w + k.x);
    const on = (k.key === K_SHIFT && state.shift) || (k.key === K_CAPS && state.caps) ||
      (k.key === K_HIRAGANA && !state.katakana) || (k.key === K_KATAKANA && state.katakana);
    const style: ButtonState = down ? "down" : on ? "on" : "up";
    const r = state.returning;
    const inset = r && here(r.key) ? Math.ceil(2 * (1 - ease.out((now - r.start) / duration.quick))) : 0;
    const w = k.w - 1 - inset * 2;
    button(c, x + inset, y + 1 + inset, w, k.h - 2 - inset * 2, style);
    if (state.cursor === i) frame(c, x - 1, y, k.w + 1, k.h, PAL.tealDark);
    label(c, k.label ?? k.key, x + inset, y + 1, w, k.h - 2, style);
  });
}

export function drawDraggedGlyph(c: CanvasRenderingContext2D, drag: DraggedKey | null) {
  if (!drag?.out) return;
  const g = glyph(drag.key.key);
  const x = Math.round(drag.x - g.w / 2);
  const y = Math.round(drag.y - g.h / 2);
  rrect(c, x - 2, y - 1, g.w + 4, g.h + 2, PAL.tealLight, PAL.tealDark);
  drawText(c, drag.key.key, x, y, PAL.text);
}

// ---- tool icons ------------------------------------------------------------

/** Tiny pixel-art icons for the tool column. (cx, cy) is the icon centre. */
export function toolIcon(c: CanvasRenderingContext2D, id: string, cx: number, cy: number, rainbow = false) {
  c.fillStyle = PAL.text;
  const px = (x: number, y: number, w = 1, h = 1) => c.fillRect(cx + x, cy + y, w, h);
  switch (id) {
    case "up":
      for (let i = 0; i < 5; i++) px(-i, -2 + i, i * 2 + 1, 1);
      break;
    case "down":
      for (let i = 0; i < 5; i++) px(-i, 2 - i, i * 2 + 1, 1);
      break;
    case "pen": {
      // pencil, tip bottom-left
      const body = rainbow ? ["#fb0018", "#fb9200", "#f3e300", "#00fb00", "#30baf3", "#8a00d3"] : null;
      for (let i = 0; i < 6; i++) {
        c.fillStyle = body ? body[i] : PAL.text;
        px(-2 + i, 3 - i, 2, 1);
        px(-1 + i, 3 - i, 2, 1);
      }
      c.fillStyle = PAL.text;
      px(-4, 4, 1, 1);
      px(-3, 4, 1, 1);
      px(-3, 3, 1, 1);
      break;
    }
    case "eraser":
      px(-4, -2, 9, 1);
      px(-4, 3, 9, 1);
      px(-4, -2, 1, 6);
      px(4, -2, 1, 6);
      px(-1, -2, 1, 6);
      c.fillStyle = PAL.keyShade;
      px(0, -1, 4, 4);
      break;
    case "thick":
      px(-1, -1, 3, 3);
      break;
    case "thin":
      px(0, 0);
      break;
    case "send":
    case "copy": {
      const dy = id === "send" ? 1 : -1;
      for (let i = 0; i < 4; i++) px(-i, (i - 4) * dy, 2 * i + 1, 1);
      px(-1, id === "send" ? 0 : -3, 3, 4);
      px(-5, 5, 11, 1);
      break;
    }
    case "clear":
      for (const [x, y] of [[-5, 0], [5, 0], [0, -5], [0, 5], [-3, -3], [3, -3], [-3, 3], [3, 3]]) px(x, y);
      px(-2, -1, 5, 3);
      break;
  }
}
