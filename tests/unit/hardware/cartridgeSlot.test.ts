import { Matrix4, Mesh, MeshBasicMaterial, Quaternion, Raycaster, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { cartridgeGeometry } from "../../../client/src/hardware/cartridge/cardGeometry";
import {
  CARD_HEIGHT, CARD_THICKNESS, CARD_WIDTH, GUIDE_RADIUS, SNAP_ANGLE, SNAP_RADIUS,
  PUSH_POP, cardAtSlot, findSlotSnap, insertionTravel, pushEjectTravel, slotFrame,
} from "../../../client/src/hardware/cartridge/slot";
import { BASE_BOTTOM, BASE_TOP, FRONT, R } from "../../../client/src/hardware/dims";
import { LITE_CARTRIDGE_SLOTS } from "../../../client/src/hardware/models/DSLite";
import { DS_CARTRIDGE_SLOTS, DSI_CARTRIDGE_SLOTS, DSI_XL_CARTRIDGE_SLOTS } from "../../../client/src/hardware/models/Handheld";
import { DS_DIMENSIONS, DSI_DIMENSIONS, DSI_XL_DIMENSIONS } from "../../../client/src/hardware/models/dimensions";

const slot = LITE_CARTRIDGE_SLOTS.ds;

describe("cartridge slot", () => {
  it.each([
    [LITE_CARTRIDGE_SLOTS, R, BASE_TOP, BASE_BOTTOM, FRONT],
    ...([
      [DS_CARTRIDGE_SLOTS, DS_DIMENSIONS],
      [DSI_CARTRIDGE_SLOTS, DSI_DIMENSIONS],
      [DSI_XL_CARTRIDGE_SLOTS, DSI_XL_DIMENSIONS],
    ] as const).map(([slots, dims]) => [slots, dims.hingeRadius, -dims.lidThickness / 2,
      -dims.lidThickness / 2 - dims.baseThickness, dims.depth - dims.hingeRadius] as const),
  ] as const)("places the label-down DS opening in the rear base", (slots, radius, top, bottom, front) => {
    const frame = slotFrame(slots.ds);
    expect(frame.mouth.z).toBeCloseTo(-radius, 1);
    expect(frame.mouth.y + CARD_THICKNESS / 2).toBeLessThan(top);
    expect(frame.mouth.y - CARD_THICKNESS / 2).toBeGreaterThan(bottom);
    expect(frame.inward.toArray()).toEqual([0, 0, 1]);
    expect(new Vector3(0, 0, 1).applyQuaternion(frame.rotation).y).toBeCloseTo(-1);
    expect(CARD_HEIGHT - frame.depth).toBeGreaterThan(0.15);
    expect(CARD_HEIGHT - frame.depth).toBeLessThan(0.3);
    if (slots.gba) {
      expect(slots.gba.position[2]).toBe(front);
      expect(slots.gba.inward).toEqual([0, 0, -1]);
    }
  });

  it("exposes future GBA slots on just the original DS and DS Lite", () => {
    expect(DS_CARTRIDGE_SLOTS.gba).toBeDefined();
    expect(LITE_CARTRIDGE_SLOTS.gba).toBeDefined();
    expect(DSI_CARTRIDGE_SLOTS.gba).toBeUndefined();
    expect(DSI_XL_CARTRIDGE_SLOTS.gba).toBeUndefined();
  });

  it("keeps the leading edge on the slot axis when the console moves", () => {
    const world = new Matrix4().makeRotationX(0.14).setPosition(4, 2, -1);
    const frame = slotFrame(slot, world);
    for (const travel of [0, frame.depth]) {
      const card = cardAtSlot(frame, travel);
      const leadingEdge = new Vector3(0, -CARD_HEIGHT / 2, 0).applyQuaternion(card.rotation).add(card.position);
      const expected = frame.mouth.clone().addScaledVector(frame.inward, travel);
      expect(leadingEdge.distanceTo(expected)).toBeCloseTo(0, 8);
    }
    const entry = cardAtSlot(frame, 0);
    expect(findSlotSnap(entry, frame).snapped?.position.equals(entry.position)).toBe(true);
  });

  it("snaps within both thresholds and gives a wider alignment hint", () => {
    const frame = slotFrame(slot);
    const candidate = (x: number, angle: number, travel = 0) => {
      const entry = cardAtSlot(frame, travel);
      return findSlotSnap({
        position: entry.position.add(new Vector3(x, 0, 0)),
        rotation: entry.rotation.clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), angle)),
      }, frame);
    };
    expect(candidate(SNAP_RADIUS - 0.01, SNAP_ANGLE - 0.01).snapped).toBeTruthy();
    expect(candidate(SNAP_RADIUS + 0.01, 0)).toMatchObject({ snapped: null, nearby: true });
    expect(candidate(0, SNAP_ANGLE + 0.01)).toMatchObject({ snapped: null, nearby: true });
    expect(candidate(0, Math.PI)).toMatchObject({ snapped: null, nearby: true });
    expect(candidate(0, 0, 0.3)).toMatchObject({ snapped: null, nearby: true });
    expect(candidate(GUIDE_RADIUS + 0.01, 0)).toMatchObject({ snapped: null, nearby: false });
  });

  it("slows into the detent, springs forward, and settles at the seated depth", () => {
    const depth = slot.depth;
    expect(insertionTravel(-0.1, depth)).toBe(0);
    expect(insertionTravel(0.7, depth)).toBeLessThan(insertionTravel(0.85, depth));
    expect(insertionTravel(0.85, depth)).toBeLessThan(depth);
    expect(insertionTravel(0.925, depth)).toBeGreaterThan(depth);
    expect(insertionTravel(1, depth)).toBe(depth);
    expect(insertionTravel(1.2, depth)).toBe(depth);
  });
});

describe("procedural DS card", () => {
  it("has the specified dimensions and uses a single geometry group", () => {
    cartridgeGeometry.computeBoundingBox();
    const size = cartridgeGeometry.boundingBox!.getSize(new Vector3());
    expect(size.x).toBeCloseTo(CARD_WIDTH, 6);
    expect(size.y).toBeCloseTo(CARD_HEIGHT, 6);
    expect(size.z).toBeCloseTo(CARD_THICKNESS, 6);
    expect(cartridgeGeometry.groups).toHaveLength(0);
  });

  it("recesses the label and contacts and preserves the keyed top corner", () => {
    const material = new MeshBasicMaterial();
    const mesh = new Mesh(cartridgeGeometry, material);
    const front = new Vector3(0, 0, -1);
    const back = new Vector3(0, 0, 1);
    const hit = (x: number, y: number, dir: Vector3) => new Raycaster(new Vector3(x, y, -dir.z), dir).intersectObject(mesh)[0]?.point.z;
    expect(hit(0, 0, front)).toBeCloseTo(CARD_THICKNESS / 2 - 0.034);
    expect(hit(-1.63, 0, front)).toBeCloseTo(CARD_THICKNESS / 2);
    expect(hit(0, -1.28, back)).toBeLessThan(hit(0.083, -1.28, back)!);
    expect(hit(1.69, 1.59, front)).toBeUndefined();
    material.dispose();
  });

  it("uses pull-out slots on the DS and DS Lite and push latches on the DSi family", () => {
    expect(slotFrame(LITE_CARTRIDGE_SLOTS.ds).release).toBe("pull");
    expect(slotFrame(DS_CARTRIDGE_SLOTS.ds).release).toBe("pull");
    expect(slotFrame(DSI_CARTRIDGE_SLOTS.ds).release).toBe("push");
    expect(slotFrame(DSI_XL_CARTRIDGE_SLOTS.ds).release).toBe("push");
  });

  it("push release presses in, pops out, rests, then clears the slot", () => {
    const depth = DSI_CARTRIDGE_SLOTS.ds.depth;
    const clear = -0.13;
    expect(pushEjectTravel(0, depth, clear)).toBeCloseTo(depth);
    expect(pushEjectTravel(0.14, depth, clear)).toBeGreaterThan(depth); // pressed past the latch
    expect(pushEjectTravel(0.5, depth, clear)).toBeCloseTo(depth - PUSH_POP); // popped and resting
    expect(pushEjectTravel(1, depth, clear)).toBeCloseTo(clear);
    // Continuous: no frame-to-frame jump bigger than the spring's own motion.
    let prev = pushEjectTravel(0, depth, clear);
    for (let i = 1; i <= 400; i++) {
      const v = pushEjectTravel(i / 400, depth, clear);
      expect(Math.abs(v - prev)).toBeLessThan(0.15);
      prev = v;
    }
  });
});
