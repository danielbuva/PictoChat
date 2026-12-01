import { describe, expect, it } from "vitest";
import {
  clampOffset, easeOffset, hitSlot, LAST_OFFSET, releaseSlot, selectedSlot,
  SLOT_COUNT, SLOT_STEP, slotRect, STRIP, stripOffset,
} from "../../../client/src/os/ui/dsiCarousel";

describe("DSi carousel selection", () => {
  it("selects the nearest center and clamps at the ends", () => {
    expect(selectedSlot(SLOT_STEP * 0.49)).toBe(0);
    expect(selectedSlot(SLOT_STEP * 0.51)).toBe(1);
    expect(selectedSlot(-100)).toBe(0);
    expect(selectedSlot(LAST_OFFSET + 100)).toBe(SLOT_COUNT - 1);
  });

  it("maps each strip marker to the center of its slot", () => {
    for (let i = 0; i < SLOT_COUNT; i++) {
      const x = STRIP.x + (i + 0.5) * STRIP.w / SLOT_COUNT;
      expect(selectedSlot(stripOffset(x))).toBe(i);
    }
    expect(stripOffset(STRIP.x - 20)).toBe(0);
    expect(stripOffset(STRIP.x + STRIP.w + 20)).toBe(LAST_OFFSET);
  });
});

describe("DSi icon hit testing", () => {
  it("hits a neighbor and rejects gaps and touches outside the row", () => {
    const first = slotRect(0, 0);
    const neighbor = slotRect(1, 0);
    expect(hitSlot(0, first.x, first.y)).toBe(0);
    expect(hitSlot(0, first.x + first.w, first.y)).toBeNull();
    expect(hitSlot(0, neighbor.x, neighbor.y)).toBe(1);
    expect(hitSlot(0, first.x, first.y + first.h)).toBeNull();
    expect(hitSlot(0, -1, first.y)).toBeNull();
  });

  it("uses the rendered bounds while the row moves by fractional pixels", () => {
    const offset = SLOT_STEP * 1.5 + 0.42;
    const rect = slotRect(2, offset);
    expect(hitSlot(offset, rect.x, rect.y)).toBe(2);
    expect(hitSlot(offset, rect.x + rect.w - 0.01, rect.y)).toBe(2);
    expect(hitSlot(offset, rect.x - 0.01, rect.y)).toBeNull();
  });
});

describe("DSi scroll physics", () => {
  it("snaps a slow release and projects a flick in its travel direction", () => {
    expect(releaseSlot(3.4 * SLOT_STEP, 0)).toBe(3);
    expect(releaseSlot(3.4 * SLOT_STEP, 400)).toBe(4);
    expect(releaseSlot(3.4 * SLOT_STEP, -600)).toBe(2);
  });

  it("limits the flick distance and keeps drag and release inside the strip", () => {
    expect(releaseSlot(5 * SLOT_STEP, 10000)).toBe(7);
    expect(releaseSlot(5 * SLOT_STEP, -10000)).toBe(3);
    expect(releaseSlot(LAST_OFFSET - 10, 10000)).toBe(SLOT_COUNT - 1);
    expect(clampOffset(LAST_OFFSET + 40)).toBe(LAST_OFFSET);
    expect(clampOffset(-40)).toBe(0);
  });

  it("settles without overshoot at different frame rates", () => {
    for (const dt of [1 / 30, 1 / 60, 1 / 120]) {
      let offset = 0;
      for (let t = 0; t < 0.5; t += dt) {
        const next = easeOffset(offset, SLOT_STEP, dt);
        expect(next).toBeGreaterThanOrEqual(offset);
        expect(next).toBeLessThanOrEqual(SLOT_STEP);
        offset = next;
      }
      expect(offset).toBe(SLOT_STEP);
    }
  });
});
