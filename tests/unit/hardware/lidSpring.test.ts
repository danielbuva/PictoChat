import { expect, it } from "vitest";
import { advanceLidSpring } from "../../../client/src/hardware/sceneMotion";

it("advances the same hinge travel in four 50 ms frames or one 200 ms frame", () => {
  const fast = { current: 0 }, slow = { current: 0 };
  const fastVelocity = { current: 0 }, slowVelocity = { current: 0 };
  for (let frame = 0; frame < 5; frame++) {
    for (let substep = 0; substep < 4; substep++) advanceLidSpring(fast, fastVelocity, 1, 1.015, 0.05);
    advanceLidSpring(slow, slowVelocity, 1, 1.015, 0.2);
    expect(slow.current).toBeCloseTo(fast.current, 12);
    expect(slowVelocity.current).toBeCloseTo(fastVelocity.current, 12);
  }
});

it.each([
  [0, 1, 1.015],
  [1, 0, 1],
  [1, 120 / 180, 1],
  [0, 155 / 180, 1],
])("lands on the selected stop from %f to %f under slow rendering", (start, target, limit) => {
  const lid = { current: start }, velocity = { current: 0 };
  advanceLidSpring(lid, velocity, target, limit, 0.2);
  expect(lid.current).not.toBe(target);
  for (let frame = 0; frame < 20; frame++) advanceLidSpring(lid, velocity, target, limit, 0.2);
  expect(lid.current).toBe(target);
  expect(velocity.current).toBe(0);
});

it("the lighter lid responds faster than the larger lid after the same release", () => {
  const lite = { current: 0 }, xl = { current: 0 };
  advanceLidSpring(lite, { current: 0 }, 0.85, 1, 0.1, "lite");
  advanceLidSpring(xl, { current: 0 }, 0.85, 1, 0.1, "dsixl");
  expect(lite.current).toBeGreaterThan(xl.current);
  expect(xl.current).toBeGreaterThan(0);
});

it("reports the impact speed before the hard stop cancels the lid's velocity", () => {
  const close = (speed: number) => {
    const lid = { current: 0.025 }, velocity = { current: -speed };
    const impact = advanceLidSpring(lid, velocity, 0, 1, 0.05, "lite");
    expect(lid.current).toBe(0);
    expect(velocity.current).toBe(0);
    expect(advanceLidSpring(lid, velocity, 0, 1, 0.05, "lite")).toBeUndefined();
    return impact!;
  };
  const slow = close(1);
  expect(slow).toBeGreaterThan(0);
  expect(close(4)).toBeGreaterThan(slow);
});
