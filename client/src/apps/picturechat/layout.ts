import { COMPOSE_H, COMPOSE_W, SCREEN_H, SCREEN_W } from "@dualscreen/shared";
import { KB_H, KB_W, KEYBOARD_MODES } from "./keys";

export type Rect = { x: number; y: number; w: number; h: number };

// Nintendo DS Instruction Booklet, p. 17, illustration 18. Logical screen pixels.
const TOOL_W = 20;
export const TOOL_COLUMN: Rect = { x: 0, y: 0, w: 24, h: SCREEN_H };
// The upper LCD is read-only. The touch rail mirrors the position on that LCD.
export const HISTORY_RAIL: Rect = { x: 0, y: 36, w: 9, h: 152 };
export const MEMBER_HEADER: Rect = { x: TOOL_COLUMN.w, y: 0, w: SCREEN_W - TOOL_COLUMN.w, h: 14 };
export const CHAT_EXIT: Rect = { x: SCREEN_W - 18, y: 1, w: 16, h: 12 };
export const MEMBER_CHIPS: Rect = {
  x: MEMBER_HEADER.x + 2,
  y: MEMBER_HEADER.y + 1,
  w: CHAT_EXIT.x - MEMBER_HEADER.x - 4,
  h: MEMBER_HEADER.h - 2,
};
const MEMBER_MORE_W = 22;
export const MEMBER_MORE: Rect = {
  x: MEMBER_CHIPS.x + MEMBER_CHIPS.w - MEMBER_MORE_W,
  y: MEMBER_CHIPS.y,
  w: MEMBER_MORE_W,
  h: MEMBER_CHIPS.h,
};
export const PROFILE_CLOSE: Rect = { x: 87, y: 84, w: 82, h: 24 };

export const BOX: Rect = { x: TOOL_COLUMN.w, y: MEMBER_HEADER.h + 2, w: COMPOSE_W + 2, h: COMPOSE_H + 2 };
export const INK_AREA: Rect = { x: BOX.x + 1, y: BOX.y + 1, w: COMPOSE_W, h: COMPOSE_H };
export const KB: Rect = { x: BOX.x + 2, y: BOX.y + BOX.h + 3, w: KB_W, h: KB_H };
export const KB_PANEL: Rect = { x: KB.x - 2, y: KB.y - 2, w: KB.w + 4, h: KB.h + 3 };

const SIDE_X = KB_PANEL.x + KB_PANEL.w + 3;
const SIDE_W = SCREEN_W - SIDE_X - 2;
export const SEND: Rect = { x: SIDE_X, y: KB.y, w: SIDE_W, h: 29 };
export const SIDE_BTNS = [
  { id: "exit", label: "", r: CHAT_EXIT },
  { id: "send", label: "SEND", r: SEND },
  { id: "copy", label: "COPY", r: { ...SEND, y: SEND.y + 30 } },
  { id: "clear", label: "CLEAR", r: { ...SEND, y: SEND.y + 60 } },
] as const;

export const TOOL_DIVIDERS: readonly Rect[] = [35, KB_PANEL.y - 1].map((y) => ({ x: 9, y, w: 13, h: 1 }));
export const TOOLS: readonly { id: string; r: Rect }[] = [
  { id: "up", y: 2, h: 15 },
  { id: "down", y: 18, h: 15 },
  { id: "pen", y: 38, h: 16 },
  { id: "eraser", y: 55, h: 16 },
  { id: "thick", y: 75, h: 10 },
  { id: "thin", y: 86, h: 10 },
  ...KEYBOARD_MODES.map((mode, i) => ({ id: "kb:" + mode, y: KB.y + i * 18, h: 17 })),
].map(({ id, y, h }) => ({ id, r: y < HISTORY_RAIL.y ? { x: 2, y, w: TOOL_W, h } : { x: 9, y, w: 13, h } }));

export const roomRect = (i: number): Rect => ({ x: 30, y: 24 + i * 35, w: 196, h: 32 });
export const ROOM_EXIT: Rect = { x: 30, y: 169, w: 75, h: 20 };
export const ROOM_PAGE: Rect = { x: 151, y: 169, w: 75, h: 20 };
