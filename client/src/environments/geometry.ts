import { BoxGeometry, BufferGeometry, CanvasTexture, Color, CylinderGeometry, Euler, Float32BufferAttribute, Matrix4, Mesh, MeshStandardMaterial, Quaternion, RepeatWrapping, SphereGeometry, SRGBColorSpace, TorusGeometry, Vector3, type Group } from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

type Point = [number, number, number];
const origin: Point = [0, 0, 0];
const unit: Point = [1, 1, 1];

/** Batch the small opaque props into a single vertex-coloured mesh. Scene units are centimetres. */
export class Props {
  private positions: number[] = [];
  private normals: number[] = [];
  private colors: number[] = [];
  constructor(private low: boolean) {}
  private add(g: BufferGeometry, at: Point, color: string, rot: Point = origin, scale: Point = unit) {
    const transform = new Matrix4().compose(new Vector3(...at), new Quaternion().setFromEuler(new Euler(...rot)), new Vector3(...scale));
    g.applyMatrix4(transform);
    const c = new Color(color), p = g.getAttribute("position"), n = g.getAttribute("normal"), idx = g.index;
    for (let i = 0; i < (idx?.count ?? p.count); i++) {
      const j = idx ? idx.getX(i) : i;
      this.positions.push(p.getX(j), p.getY(j), p.getZ(j));
      this.normals.push(n.getX(j), n.getY(j), n.getZ(j));
      this.colors.push(c.r, c.g, c.b);
    }
    g.dispose();
  }
  box(size: Point, at: Point, color: string, rot: Point = origin, radius = 0) {
    const g = radius && !this.low ? new RoundedBoxGeometry(...size, 1, radius) : new BoxGeometry(...size);
    this.add(g, at, color, rot);
  }
  cylinder(top: number, bottom: number, height: number, at: Point, color: string, rot: Point = origin) {
    this.add(new CylinderGeometry(top, bottom, height, this.low ? 12 : 24), at, color, rot);
  }
  ring(radius: number, tube: number, at: Point, color: string, rot: Point, scale: Point = unit) {
    this.add(new TorusGeometry(radius, tube, this.low ? 5 : 8, this.low ? 14 : 28), at, color, rot, scale);
  }
  cushion(radius: Point, at: Point, color: string, yaw: number) {
    const g = new SphereGeometry(1, this.low ? 24 : 40, this.low ? 10 : 16);
    const pos = g.getAttribute("position");
    const soften = (v: number, exponent: number) => Math.sign(v) * Math.pow(Math.abs(v), exponent);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const corner = Math.abs(2 * x * z);
      // Fold the fabric toward its stitched corners, with a shallow tuck along the side seam.
      const tuck = 1 - 0.055 * Math.exp(-90 * y * y);
      pos.setXYZ(i, soften(x, 0.45) * tuck, soften(y, 0.68) * (1 - 0.6 * corner) + 0.16 * corner, soften(z, 0.45) * tuck);
    }
    g.computeVertexNormals();
    this.add(g, at, color, [0, yaw, 0], radius);
  }
  finish() {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute("normal", new Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute("color", new Float32BufferAttribute(this.colors, 3));
    return new Mesh(geometry, new MeshStandardMaterial({ vertexColors: true, roughness: 0.86 }));
  }
}

export function surfaceTexture(size: number, anisotropy: number, paint: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(size / 256, size / 256);
  paint(ctx);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.anisotropy = anisotropy;
  return texture;
}

export function disposeRoom(room: Group) {
  room.traverse(obj => {
    if (!(obj instanceof Mesh)) return;
    obj.geometry.dispose();
    for (const material of Array.isArray(obj.material) ? obj.material : [obj.material]) {
      material.map?.dispose();
      material.dispose();
    }
  });
}
