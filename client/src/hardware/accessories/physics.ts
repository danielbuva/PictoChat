import { Matrix4, Vector3 } from "three";

export const STEP = 1 / 120;
const MAX_SUBSTEPS = 4;
const SOLVER_PASSES = 9;
const GRAVITY = 981; // cm/s²
const MAX_TRAVEL = 0.48; // cm per substep
const DAMPING = 0.975;
const EPSILON = 1e-6;
const NO_PENDANTS: readonly Vector3[] = [];

/** A sphere against an oriented rounded box (a box core swept by a sphere). */
export class RoundedShell {
  private readonly world = new Matrix4();
  private readonly inverse = new Matrix4();
  private readonly local = new Vector3();
  private readonly horizontalExtent = new Vector3();
  private readonly core: Vector3;

  constructor(halfSize: Vector3, private readonly roundness: number) {
    this.core = halfSize.clone().addScalar(-roundness);
    this.setTransform(this.world);
  }

  setTransform(transform: Matrix4) {
    this.world.copy(transform);
    this.inverse.copy(transform).invert();
    const m = transform.elements;
    const { x, y, z } = this.core;
    this.horizontalExtent.set(
      Math.abs(m[0]) * x + Math.abs(m[4]) * y + Math.abs(m[8]) * z + this.roundness,
      Math.abs(m[1]) * x + Math.abs(m[5]) * y + Math.abs(m[9]) * z + this.roundness,
      Math.abs(m[2]) * x + Math.abs(m[6]) * y + Math.abs(m[10]) * z + this.roundness,
    );
  }

  signedDistance(point: Vector3) {
    const p = this.local.copy(point).applyMatrix4(this.inverse);
    const dx = Math.abs(p.x) - this.core.x;
    const dy = Math.abs(p.y) - this.core.y;
    const dz = Math.abs(p.z) - this.core.z;
    return Math.hypot(Math.max(0, dx), Math.max(0, dy), Math.max(0, dz))
      + Math.min(0, Math.max(dx, dy, dz)) - this.roundness;
  }

  project(point: Vector3, radius: number, minY: number) {
    const m = this.world.elements;
    const worldX = point.x - m[12];
    const worldZ = point.z - m[14];
    const limitX = this.horizontalExtent.x + radius;
    const limitZ = this.horizontalExtent.z + radius;
    if (Math.abs(worldX) >= limitX || Math.abs(worldZ) >= limitZ
      || Math.abs(point.y - m[13]) >= this.horizontalExtent.y + radius) return;

    const p = this.local.copy(point).applyMatrix4(this.inverse);
    const { x, y, z } = p;
    const dx = Math.abs(x) - this.core.x;
    const dy = Math.abs(y) - this.core.y;
    const dz = Math.abs(z) - this.core.z;
    const sx = Math.sign(x) || 1;
    const sy = Math.sign(y) || 1;
    const sz = Math.sign(z) || 1;
    const clearance = this.roundness + radius + EPSILON;

    if (dx <= 0 && dy <= 0 && dz <= 0) {
      if (dy >= dx && dy >= dz) p.y = sy * (this.core.y + clearance);
      else if (dz >= dx) p.z = sz * (this.core.z + clearance);
      else p.x = sx * (this.core.x + clearance);
    } else {
      const nx = Math.max(0, dx) * sx;
      const ny = Math.max(0, dy) * sy;
      const nz = Math.max(0, dz) * sz;
      const distanceSquared = nx * nx + ny * ny + nz * nz;
      if (distanceSquared >= clearance * clearance) return;
      const correction = clearance / Math.sqrt(distanceSquared) - 1;
      p.set(x + nx * correction, y + ny * correction, z + nz * correction);
    }
    p.applyMatrix4(this.world);

    if (p.y >= minY) {
      point.copy(p);
      return;
    }

    // At the table the nearest exit can point down through the floor. Keep the
    // contact on the table and step out toward the nearest horizontal box edge.
    point.y = minY;
    if (this.signedDistance(point) >= radius) return;
    if (limitX - Math.abs(worldX) < limitZ - Math.abs(worldZ)) {
      point.x = m[12] + (Math.sign(worldX) || 1) * (limitX + EPSILON);
    } else {
      point.z = m[14] + (Math.sign(worldZ) || 1) * (limitZ + EPSILON);
    }
  }
}

export function projectContacts(point: Vector3, radius: number, floor: number, shells: readonly RoundedShell[], floorRadius = radius) {
  const minY = floor + floorRadius;
  point.y = Math.max(point.y, minY);
  for (const shell of shells) shell.project(point, radius, minY);
}

/** One pinned particle, equally spaced cord links, and an optional heavier pendant. */
export class Cord {
  readonly points: Vector3[];
  private readonly previous: Vector3[];
  private readonly motion = new Vector3();
  private readonly frameAnchor = new Vector3();
  private readonly substepAnchor = new Vector3();
  private remaining = 0;

  constructor(
    readonly links: number,
    readonly linkLength: number,
    readonly cordRadius: number,
    readonly pendantRadius = cordRadius,
    readonly pendantOffset = 0,
    private readonly pendantThickness = pendantRadius,
  ) {
    this.points = Array.from({ length: links + 1 }, () => new Vector3());
    this.previous = this.points.map(() => new Vector3());
  }

  reset(anchor: Vector3, direction: Vector3, floor: number, shells: readonly RoundedShell[]) {
    this.frameAnchor.copy(anchor);
    this.points[0].copy(anchor);
    for (let i = 1; i <= this.links; i++) {
      const pendant = i === this.links;
      this.points[i].copy(anchor).addScaledVector(direction, i * this.linkLength + (pendant ? this.pendantOffset : 0));
      this.collide(i, floor, shells);
      this.previous[i].copy(this.points[i]);
    }
    this.remaining = 0;
  }

  advance(dt: number, anchor: Vector3, floor: number, shells: readonly RoundedShell[], pendants = NO_PENDANTS, passes = SOLVER_PASSES) {
    const elapsed = Math.min(dt, MAX_SUBSTEPS * STEP);
    if (!(elapsed > 0)) return;
    this.remaining += elapsed;
    while (this.remaining >= STEP - EPSILON) {
      this.remaining = Math.max(0, this.remaining - STEP);
      this.substepAnchor.lerpVectors(this.frameAnchor, anchor, Math.max(0, 1 - this.remaining / elapsed));
      this.step(this.substepAnchor, floor, shells, pendants, passes);
    }
    this.frameAnchor.copy(anchor);
  }

  /** Add a one-off velocity in cm/s, for example to a dropped or picked-up cord. */
  impulse(velocity: Vector3) {
    this.motion.copy(velocity).multiplyScalar(STEP).clampLength(0, MAX_TRAVEL);
    for (let i = 1; i <= this.links; i++) this.previous[i].sub(this.motion);
  }

  private step(anchor: Vector3, floor: number, shells: readonly RoundedShell[], pendants: readonly Vector3[], passes: number) {
    this.points[0].copy(anchor);
    for (let i = 1; i <= this.links; i++) {
      const point = this.points[i];
      const last = this.previous[i];
      this.motion.subVectors(point, last).multiplyScalar(DAMPING).clampLength(0, MAX_TRAVEL);
      last.copy(point);
      point.add(this.motion);
      point.y -= GRAVITY * STEP * STEP;
    }

    for (let pass = 0; pass < passes; pass++) {
      // The final pass works from the pin outwards with no backtracking. It
      // removes stretch under the pendant's weight while respecting contacts.
      const final = pass === passes - 1;
      for (let i = 1; i <= this.links; i++) {
        const a = this.points[i - 1];
        const b = this.points[i];
        const pendant = i === this.links;
        const target = this.linkLength + (pendant ? this.pendantOffset : 0);
        this.motion.subVectors(b, a);
        const distance = this.motion.length();
        if (distance < EPSILON) this.motion.set(0, target, 0);
        else this.motion.multiplyScalar(1 - target / distance);
        const bWeight = i === 1 || final ? 1 : pendant && this.pendantOffset > 0 ? 0.32 : 0.5;
        if (bWeight < 1) a.addScaledVector(this.motion, 1 - bWeight);
        b.addScaledVector(this.motion, -bWeight);
        if (final) this.collide(i, floor, shells, pendants);
      }
      if (!final) {
        for (let i = 1; i <= this.links; i++) this.collide(i, floor, shells, pendants);
      }
    }
  }

  private collide(i: number, floor: number, shells: readonly RoundedShell[], pendants = NO_PENDANTS, passes = SOLVER_PASSES) {
    const point = this.points[i];
    if (i < this.links || this.pendantOffset === 0) {
      projectContacts(point, this.cordRadius, floor, shells);
      return;
    }
    // Use a flatter ellipsoid between charms so they can pass over each other.
    for (const other of pendants) {
      const dx = point.x - other.x;
      const dy = (point.y - other.y) * 2;
      const dz = point.z - other.z;
      const horizontal = dx * dx + dz * dz;
      const separation = this.pendantRadius * 1.5;
      const target = separation * separation - dy * dy;
      if (horizontal >= target) continue;
      if (horizontal < EPSILON) {
        point.x += Math.sqrt(target);
      } else {
        const correction = Math.sqrt(target / horizontal) - 1;
        point.x += dx * correction;
        point.z += dz * correction;
      }
    }
    // Use the full collision sphere against the shell, and allow the charm to lie flat on the table.
    const vertical = Math.min(1, Math.abs(point.y - this.points[i - 1].y) / (this.linkLength + this.pendantOffset));
    const floorRadius = Math.hypot(this.pendantRadius * vertical, this.pendantThickness * Math.sqrt(1 - vertical * vertical));
    projectContacts(point, this.pendantRadius, floor, shells, floorRadius);
  }
}
