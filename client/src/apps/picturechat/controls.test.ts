import { COMPOSE_W, INK_RAINBOW_FIRST } from "@dualscreen/shared";
import { expect, it } from "vitest";
import { Composer } from "./composer";
import { K_BACK, K_ENTER, K_SPACE, physicalKey } from "./keyboard";

it("maps physical input to slots on the current chat keyboard", () => {
  expect(physicalKey("roman", false, "q")).toMatchObject({ key: "q", row: 1 });
  expect(physicalKey("roman", true, "q")).toMatchObject({ key: "Q", row: 1 });
  expect(physicalKey("roman", true, "1")?.key).toBe("!");
  expect(physicalKey("accent", false, "Á")?.key).toBe("Á");
  expect(physicalKey("kana", true, "ア")?.key).toBe("ア");
  expect(physicalKey("symbol", false, "#")?.key).toBe("#");
  expect(physicalKey("emoji", false, "☺")?.key).toBe("☺");
  expect(physicalKey("symbol", false, "q")).toBeUndefined();
  expect(physicalKey("emoji", false, "🦊")).toBeUndefined();
  expect(physicalKey("roman", false, K_ENTER)).toBeUndefined();
  expect(physicalKey("kana", false, "\b")?.key).toBe(K_BACK);
  expect(physicalKey("symbol", false, "\n")?.key).toBe(K_ENTER);
  expect(physicalKey("emoji", false, " ")?.key).toBe(K_SPACE);
});

it("colors the same rainbow stroke independently of pointer sample frequency", () => {
  const sparse = new Composer();
  const dense = new Composer();
  for (const c of [sparse, dense]) {
    c.rainbow = true;
    c.strokeStart(20, 20);
  }
  sparse.strokeMove(38, 20);
  for (let x = 21; x <= 38; x++) dense.strokeMove(x, 20);
  expect(sparse.bitmap.px).toEqual(dense.bitmap.px);
  const start = 20 * COMPOSE_W + 20;
  expect([...sparse.bitmap.px.slice(start, start + 8)]).toEqual([
    ...Array(4).fill(INK_RAINBOW_FIRST), ...Array(4).fill(INK_RAINBOW_FIRST + 1),
  ]);
});
