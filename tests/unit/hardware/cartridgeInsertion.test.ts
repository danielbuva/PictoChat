import { describe, expect, it } from "vitest";
import { advanceInsertion, type InsertionEvent, type InsertionState } from "../../../client/src/hardware/cartridge/insertion";

const idle: InsertionState = { phase: "idle" };

function steps(events: InsertionEvent[], start: InsertionState = idle) {
  const states = [start];
  for (const event of events) states.push(advanceInsertion(states[states.length - 1], event));
  return states.slice(1);
}

describe("cartridge insertion state", () => {
  it("holds, aligns, seats, ejects and returns one card", () => {
    const states = steps([{ type: "pickUp", cartridgeId: "card-a" }, { type: "align" }, { type: "aligned" },
      { type: "seated" }, { type: "eject" }, { type: "extracted" }, { type: "returned" }]);
    expect(states.map((state) => state.phase)).toEqual(["held", "aligning", "inserting", "inserted", "ejecting", "returning", "idle"]);
    expect(states.slice(0, -1).every((state) => state.phase !== "idle" && state.cartridgeId === "card-a")).toBe(true);
  });

  it("runs the same seating stages for the imperative action and handles replacement", () => {
    const states = steps([{ type: "insert", cartridgeId: "card-a" }, { type: "aligned" }, { type: "seated" },
      { type: "insert", cartridgeId: "card-b" }, { type: "extracted" }, { type: "returned" },
      { type: "aligned" }, { type: "seated" }]);
    expect(states.map((state) => state.phase)).toEqual(["aligning", "inserting", "inserted", "ejecting", "returning", "aligning", "inserting", "inserted"]);
    expect(states[5]).toEqual({ phase: "aligning", cartridgeId: "card-b" });
    expect(states[7]).toEqual({ phase: "inserted", cartridgeId: "card-b" });
  });

  it("returns a dropped card and rejects duplicate or out-of-order events", () => {
    expect(steps([{ type: "pickUp", cartridgeId: "card-a" }, { type: "drop" }, { type: "returned" }]).at(-1)).toEqual(idle);
    expect(advanceInsertion(idle, { type: "eject" })).toBe(idle);
    const inserting = { phase: "inserting", cartridgeId: "card-a" } as const;
    expect(advanceInsertion(inserting, { type: "insert", cartridgeId: "card-b" })).toBe(inserting);
    expect(advanceInsertion(inserting, { type: "reset" })).toEqual(idle);
    const inserted = { phase: "inserted", cartridgeId: "card-a" } as const;
    expect(advanceInsertion(inserted, { type: "insert", cartridgeId: "card-a" })).toBe(inserted);
  });
});
