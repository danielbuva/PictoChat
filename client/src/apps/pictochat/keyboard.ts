/**
 * On-screen keyboard pages. Geometry is in keyboard-local logical pixels:
 * 5 rows of 18px, 16px key unit, 192px wide.
 */
export const KEYBOARD_MODES = ["roman", "accent", "kana", "symbol", "emoji"] as const;
export type KeyboardMode = (typeof KEYBOARD_MODES)[number];

/** Special key ids. Everything else is a character to type. */
export const K_BACK = "⌫";
export const K_ENTER = "↵";
export const K_SHIFT = "⇧";
export const K_CAPS = "CAPS";
export const K_SPACE = "SPACE";
export const K_HIRAGANA = "hiragana";
export const K_KATAKANA = "katakana";
export const K_DAKUTEN = "dakuten";
export const K_HANDAKUTEN = "handakuten";
export const K_SMALL = "small";
export const SPECIAL_KEYS = new Set([
  K_BACK, K_ENTER, K_SHIFT, K_CAPS, K_SPACE, K_HIRAGANA, K_KATAKANA, K_DAKUTEN, K_HANDAKUTEN, K_SMALL,
]);

export interface Key {
  key: string;
  label?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  row: number;
}

export const KB_ROW_H = 18;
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
