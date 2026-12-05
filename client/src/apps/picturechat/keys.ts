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
