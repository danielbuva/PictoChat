import * as THREE from "three";
import type { StrapId } from "./catalog";
import { projectContacts, type RoundedShell } from "./physics";

const SIDES = 12;
const SAMPLES_PER_LINK = 3;
const POSITION_TOLERANCE_SQ = 0.001 ** 2; // A hundredth of a millimetre.
const PROFILE = Array.from({ length: SIDES }, (_, i) => {
  const angle = i * Math.PI * 2 / SIDES;
  return [Math.cos(angle), Math.sin(angle)] as const;
});

/** A closed wrist loop draped along a simulated centreline.
 * The blue webbing has a flat profile and stitched edges, the pink loop is round.
 */
export class LoopGeometry extends THREE.BufferGeometry {
  private readonly curve: THREE.CatmullRomCurve3;
  private readonly centres: THREE.Vector3[];
  private readonly positions: THREE.BufferAttribute;
  private readonly normals: THREE.BufferAttribute;
  private readonly tangent = new THREE.Vector3();
  private readonly cross = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly across = new THREE.Vector3();
  private readonly normal = new THREE.Vector3();
  private readonly halfWidth: number;
  private readonly halfThickness: number;
  private readonly drawnSpine: THREE.Vector3[];
  private readonly drawnOutward = new THREE.Vector3();
  private drawnFloor?: number;

  constructor(style: StrapId, private readonly links: number) {
    super();
    const woven = style === "blue";
    this.halfWidth = woven ? 0.239 : 0.104;
    this.halfThickness = woven ? 0.052 : this.halfWidth;
    this.drawnSpine = Array.from({ length: links + 1 }, () => new THREE.Vector3());
    const knots = Array.from({ length: (links - 1) * 2 }, () => new THREE.Vector3());
    this.curve = new THREE.CatmullRomCurve3(knots, true);
    const rings = knots.length * SAMPLES_PER_LINK;
    this.centres = Array.from({ length: rings }, () => new THREE.Vector3());
    this.positions = new THREE.BufferAttribute(new Float32Array(rings * SIDES * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.normals = this.positions.clone();
    this.setAttribute("position", this.positions);
    this.setAttribute("normal", this.normals);
    const colors = new Float32Array(rings * SIDES * 3);
    const base = new THREE.Color(woven ? "#526e96" : "#e18fa5");
    const edge = new THREE.Color(woven ? "#a0b8ca" : "#e18fa5");
    const color = new THREE.Color();
    const indices: number[] = [];
    for (let ring = 0; ring < rings; ring++) {
      for (let side = 0; side < SIDES; side++) {
        const a = ring * SIDES + side;
        const b = ring * SIDES + (side + 1) % SIDES;
        const c = ((ring + 1) % rings) * SIDES + side;
        const d = ((ring + 1) % rings) * SIDES + (side + 1) % SIDES;
        indices.push(a, b, c, b, d, c);
        color.copy(side % (SIDES / 2) === 0 ? edge : base).multiplyScalar(woven && ring % 2 === 0 ? 0.86 : 1);
        color.toArray(colors, a * 3);
      }
    }
    this.setIndex(indices);
    this.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  }

  update(spine: readonly THREE.Vector3[], outward: THREE.Vector3, floor: number, shells: readonly RoundedShell[], shellMoved = false) {
    if (!shellMoved && floor === this.drawnFloor && outward.distanceToSquared(this.drawnOutward) < POSITION_TOLERANCE_SQ &&
      !spine.some((point, i) => point.distanceToSquared(this.drawnSpine[i]) >= POSITION_TOLERANCE_SQ)) return;

    spine.forEach((point, i) => this.drawnSpine[i].copy(point));
    this.drawnOutward.copy(outward);
    this.drawnFloor = floor;
    this.tangent.subVectors(spine[this.links], spine[1]);
    if (this.tangent.x ** 2 + this.tangent.z ** 2 < 0.04) this.tangent.copy(outward);
    this.across.set(-this.tangent.z, 0, this.tangent.x).normalize();
    const knots = this.curve.points;
    for (let i = 0; i < knots.length; i++) {
      const j = Math.min(i, knots.length - i);
      const width = 1.33 * Math.sin(Math.PI * j / (this.links - 1)) ** 0.65;
      const knot = knots[i].copy(spine[j + 1]).addScaledVector(this.across, i < this.links ? width : -width);
      projectContacts(knot, this.halfWidth, floor, shells, this.halfThickness);
    }
    const rings = this.centres.length;
    for (let i = 0; i < rings; i++) {
      const centre = this.curve.getPoint(i / rings, this.centres[i]);
      projectContacts(centre, this.halfWidth, floor, shells, this.halfThickness);
    }
    for (let i = 0; i < rings; i++) {
      const centre = this.centres[i];
      this.tangent.subVectors(this.centres[(i + 1) % rings], this.centres[(i + rings - 1) % rings]).normalize();
      this.cross.set(this.tangent.z, 0, -this.tangent.x);
      if (this.cross.lengthSq() < 0.001) this.cross.copy(this.across);
      this.cross.normalize();
      this.up.crossVectors(this.tangent, this.cross);
      if (this.up.lengthSq() < 0.001) this.up.set(0, 1, 0);
      this.up.normalize();
      for (let side = 0; side < SIDES; side++) {
        const [x, y] = PROFILE[side];
        const index = i * SIDES + side;
        this.positions.setXYZ(index,
          centre.x + this.cross.x * x * this.halfWidth + this.up.x * y * this.halfThickness,
          centre.y + this.up.y * y * this.halfThickness,
          centre.z + this.cross.z * x * this.halfWidth + this.up.z * y * this.halfThickness,
        );
        this.normal.copy(this.cross).multiplyScalar(x / this.halfWidth)
          .addScaledVector(this.up, y / this.halfThickness).normalize();
        this.normals.setXYZ(index, this.normal.x, this.normal.y, this.normal.z);
      }
    }
    this.positions.needsUpdate = true;
    this.normals.needsUpdate = true;
  }
}
