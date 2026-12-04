import { expect, it } from "vitest";
import { COMPOSE_H, COMPOSE_W, INK_RAINBOW_FIRST, INK_RAINBOW_LAST, createBitmap } from "@dualscreen/shared";
import { Composer } from "../../client/src/apps/picturechat/composer";

it.each([
  { direction: "right", x: COMPOSE_W - 8, y: COMPOSE_H - 1, dx: 7, dy: 0 },
  { direction: "down", x: COMPOSE_W - 1, y: COMPOSE_H - 13, dx: 0, dy: 12 },
])("moves every ink pixel $direction when only that translation fits", ({ x, y, dx, dy }) => {
  const composer = new Composer();
  composer.setNameTag(24);
  const message = createBitmap();
  message.px[4 * COMPOSE_W + 17] = INK_RAINBOW_FIRST;
  message.px[y * COMPOSE_W + x] = INK_RAINBOW_LAST;

  const original = message.px.slice();
  const expected = createBitmap();
  expected.px[(4 + dy) * COMPOSE_W + 17 + dx] = INK_RAINBOW_FIRST;
  expected.px[(y + dy) * COMPOSE_W + x + dx] = INK_RAINBOW_LAST;
  expect(composer.load(message)).toBe(true);
  expect(composer.bitmap).toEqual(expected);
  expect(message.px).toEqual(original);
});
