import { SCREEN_H, SCREEN_W } from "@dualscreen/shared";
import { expect, it } from "vitest";
import {
  BOX,
  CHAT_EXIT,
  INK_AREA,
  KB_PANEL,
  MEMBER_CHIPS,
  MEMBER_HEADER,
  SIDE_BTNS,
  TOOLS,
} from "../../client/src/apps/picturechat/layout";

it("places the roster and Exit above the input board and the keyboard below it", () => {
  expect(MEMBER_HEADER.y).toBe(0);
  expect(MEMBER_HEADER.y + MEMBER_HEADER.h).toBeLessThanOrEqual(BOX.y);
  expect(MEMBER_CHIPS.x + MEMBER_CHIPS.w).toBeLessThanOrEqual(CHAT_EXIT.x);
  expect(SCREEN_W - (CHAT_EXIT.x + CHAT_EXIT.w)).toBeLessThanOrEqual(2);
  expect(CHAT_EXIT.y + CHAT_EXIT.h).toBeLessThanOrEqual(BOX.y);
  expect(INK_AREA).toEqual({ x: BOX.x + 1, y: BOX.y + 1, w: 228, h: 80 });
  expect(BOX.y + BOX.h).toBeLessThanOrEqual(KB_PANEL.y);
});

it("keeps the board, keyboard and touch controls disjoint and on screen", () => {
  const regions = [MEMBER_CHIPS, BOX, KB_PANEL, ...TOOLS.map(({ r }) => r), ...SIDE_BTNS.map(({ r }) => r)];
  for (const [i, a] of regions.entries()) {
    expect(a.x).toBeGreaterThanOrEqual(0);
    expect(a.y).toBeGreaterThanOrEqual(0);
    expect(a.x + a.w).toBeLessThanOrEqual(SCREEN_W);
    expect(a.y + a.h).toBeLessThanOrEqual(SCREEN_H);
    for (const b of regions.slice(i + 1)) {
      const overlaps = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
      expect(overlaps, `${JSON.stringify(a)} overlaps ${JSON.stringify(b)}`).toBe(false);
    }
  }
});
