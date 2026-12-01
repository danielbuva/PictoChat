import { describe, expect, it } from "vitest";
import { Matrix4, Vector3 } from "three";
import { Cord, RoundedShell, STEP, projectContacts } from "./physics";

const FLOOR = -1.66;
const ANCHOR = new Vector3(4.4, -0.99, -0.69);
const REAR = new Vector3(0, 0, -1);
const CORD_RADIUS = 0.033;

function linkError(cord: Cord) {
  let max = 0;
  for (let i = 1; i <= cord.links; i++) {
    const target = cord.linkLength + (i === cord.links ? cord.pendantOffset : 0);
    max = Math.max(max, Math.abs(cord.points[i].distanceTo(cord.points[i - 1]) - target));
  }
  return max;
}

describe("pendant and wrist cord", () => {
  it("runs the same fixed substeps at 60 Hz and 120 Hz", () => {
    const a = new Cord(8, 0.25, CORD_RADIUS);
    const b = new Cord(8, 0.25, CORD_RADIUS);
    a.reset(ANCHOR, REAR, FLOOR, []);
    b.reset(ANCHOR, REAR, FLOOR, []);
    for (let i = 0; i < 300; i++) {
      a.advance(2 * STEP, ANCHOR, FLOOR, []);
      b.advance(STEP, ANCHOR, FLOOR, []);
      b.advance(STEP, ANCHOR, FLOOR, []);
    }
    expect(a.points).toEqual(b.points);
    expect(linkError(a)).toBeLessThan(0.008);
  });

  it("holds link distances and settles hanging from an elevated anchor", () => {
    const anchor = new Vector3(0, 5, 0);
    const cord = new Cord(8, 0.29, CORD_RADIUS, 0.74, 0.59, 0.24);
    cord.reset(anchor, REAR, FLOOR, []);
    const previous = new Vector3();
    for (let n = 0; n < 1_500; n++) {
      previous.copy(cord.points[cord.links]);
      cord.advance(STEP, anchor, FLOOR, []);
    }
    const pendant = cord.points[cord.links];
    expect(pendant.distanceTo(previous)).toBeLessThan(0.0001);
    expect(pendant.y).toBeCloseTo(anchor.y - cord.links * cord.linkLength - cord.pendantOffset, 1);
    expect(linkError(cord)).toBeLessThan(0.025);
  });

  it("keeps spheres above the floor and outside a rotated rounded shell", () => {
    const shell = new RoundedShell(new Vector3(2, 0.61, 1), 0.25);
    const transform = new Matrix4().makeRotationY(0.5).setPosition(1, FLOOR + 0.61, -2);
    shell.setTransform(transform);
    const corner = new Vector3(1.99, 0.6, 0.99).applyMatrix4(transform);
    expect(shell.signedDistance(corner)).toBeGreaterThan(0.1);

    const contact = new Vector3(0, -0.56, 0).applyMatrix4(transform);
    projectContacts(contact, 0.11, FLOOR, [shell]);
    expect(contact.y).toBeGreaterThanOrEqual(FLOOR + 0.11);
    expect(shell.signedDistance(contact)).toBeGreaterThanOrEqual(0.11);
  });

  it("settles three charms from the same pin without stacking on the table", () => {
    const anchor = new Vector3(0, FLOOR + 0.7, 0);
    const cords = [0.29, 0.236, 0.195].map((length) => new Cord(8, length, 0.064, 0.78, 0.59, 0.24));
    for (const [i, cord] of cords.entries()) {
      const direction = new Vector3(i - 1, -0.2, -1).normalize();
      cord.reset(anchor, direction, FLOOR, []);
    }
    const tips = cords.map((cord) => cord.points[cord.links]);
    const neighbours = tips.map((tip) => tips.filter((other) => tip !== other));
    for (let n = 0; n < 600; n++) {
      cords.forEach((cord, i) => cord.advance(STEP, anchor, FLOOR, [], neighbours[i]));
    }
    for (const [i, cord] of cords.entries()) {
      expect(linkError(cord)).toBeLessThan(0.05);
      for (const other of neighbours[i]) expect(other.distanceTo(tips[i])).toBeGreaterThan(0.95);
    }
  });

  it("survives 10,000 steps with large impulses, movement and a swinging lid", () => {
    const base = new RoundedShell(new Vector3(6.65, 0.585, 3.695), 0.22);
    const lid = new RoundedShell(new Vector3(6.65, 0.49, 3.45), 0.24);
    const shells = [base, lid];
    const baseOffset = new Matrix4().makeTranslation(0, -1.075, 3.205);
    const lidOffset = new Matrix4().makeTranslation(0, 0, 3.45);
    const basePose = new Matrix4();
    const lidPose = new Matrix4();
    const motion = new Matrix4();
    const anchor = new Vector3();
    const impulse = new Vector3();
    const charms = new Cord(8, 0.29, CORD_RADIUS, 0.74, 0.59, 0.24);
    const strap = new Cord(11, 0.59, 0.07);
    let closest = Infinity;
    let lowest = Infinity;
    let farthest = 0;
    for (let n = 0; n < 10_000; n++) {
      motion.makeRotationZ(Math.sin(n * 0.025) * 0.045).setPosition(0.19 * Math.sin(n * 0.043), 0.3, 0);
      base.setTransform(basePose.multiplyMatrices(motion, baseOffset));
      lidPose.makeRotationX(-1.38 + Math.cos(n * 0.013) * 1.38).multiply(lidOffset).premultiply(motion);
      lid.setTransform(lidPose);
      anchor.copy(ANCHOR).applyMatrix4(motion);
      for (const cord of [charms, strap]) {
        if (!n) cord.reset(anchor, REAR, FLOOR, shells);
        if (n % 11 === 0) cord.impulse(impulse.set(50_000 * Math.sin(n), -18_000, 27_000 * Math.cos(n)));
        if (n % 71 === 0) cord.advance(3, anchor, FLOOR, shells); // Tab resumed after stalling.
        else cord.advance(STEP, anchor, FLOOR, shells);
        for (let i = 1; i < cord.points.length; i++) {
          const point = cord.points[i];
          const radius = i === cord.links ? cord.pendantRadius : cord.cordRadius;
          closest = Math.min(closest, base.signedDistance(point) - radius, lid.signedDistance(point) - radius);
          lowest = Math.min(lowest, point.y - FLOOR);
          farthest = Math.max(farthest, point.distanceTo(anchor));
        }
      }
    }
    expect(closest).toBeGreaterThan(-0.001);
    expect(lowest).toBeGreaterThanOrEqual(CORD_RADIUS - 1e-6);
    expect(farthest).toBeLessThan(7.4);
  });
});
