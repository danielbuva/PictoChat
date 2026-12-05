import { BoxGeometry, BufferGeometry, Float32BufferAttribute, MeshStandardMaterial, Path, Shape, ShapeGeometry } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { CARD_ATLAS_SIZE, LABEL_RECT } from "./labelTexture";
import { CARD_HEIGHT, CARD_THICKNESS, CARD_WIDTH } from "./slot";

type Point = [x: number, y: number];
type UVMap = (x: number, y: number) => Point;

const halfW = CARD_WIDTH / 2;
const halfH = CARD_HEIGHT / 2;
const halfT = CARD_THICKNESS / 2;

/** Octagonal corners with a keyed diagonal at the right end of the grip. */
const outline: Point[] = [
  [-halfW + 0.06, -halfH], [halfW - 0.06, -halfH], [halfW, -halfH + 0.06],
  [halfW, halfH - 0.32], [halfW - 0.34, halfH], [-halfW + 0.08, halfH],
  [-halfW, halfH - 0.08], [-halfW, -halfH + 0.06],
];
const bevelOutline = outline.map(([x, y]): Point => [x * 0.985, y * 0.985]);

function chamferedRect(left: number, bottom: number, right: number, top: number, c: number): Point[] {
  return [
    [left + c, bottom], [right - c, bottom], [right, bottom + c], [right, top - c],
    [right - c, top], [left + c, top], [left, top - c], [left, bottom + c],
  ];
}

function trace(path: Path, points: Point[]) {
  path.moveTo(...points[0]);
  for (const point of points.slice(1)) path.lineTo(...point);
  path.closePath();
  return path;
}

function atlas(x: number, y: number): Point {
  return [x / CARD_ATLAS_SIZE, 1 - y / CARD_ATLAS_SIZE];
}

const shellUV: UVMap = (x, y) => atlas(64 + x * 32, 228 - y * 13);
const cavityUV: UVMap = () => atlas(160, 228);
const pinUV: UVMap = (_, y) => atlas(224, 211 - (y + 0.99) * 50);

/** The front ring and rear panel have real holes, closed by recessed planes. */
export function createCardGeometry() {
  const parts: BufferGeometry[] = [];

  function add(geometry: BufferGeometry, uv: UVMap) {
    const part = geometry.index ? geometry.toNonIndexed() : geometry;
    if (part !== geometry) geometry.dispose();
    const positions = part.getAttribute("position");
    const coords: number[] = [];
    for (let i = 0; i < positions.count; i++) coords.push(...uv(positions.getX(i), positions.getY(i)));
    part.setAttribute("uv", new Float32BufferAttribute(coords, 2));
    parts.push(part);
  }

  function face(points: Point[], holes: Point[][], z: number, front: boolean, uv: UVMap) {
    const shape = new Shape();
    trace(shape, points);
    shape.holes = holes.map((ring) => trace(new Path(), ring));
    const indexed = new ShapeGeometry(shape);
    const geometry = indexed.toNonIndexed();
    indexed.dispose();
    geometry.translate(0, 0, z);
    if (!front) {
      const position = geometry.getAttribute("position");
      for (let i = 0; i < position.count; i += 3) {
        const x = position.getX(i);
        const y = position.getY(i);
        position.setXY(i, position.getX(i + 2), position.getY(i + 2));
        position.setXY(i + 2, x, y);
      }
      geometry.computeVertexNormals();
    }
    add(geometry, uv);
  }

  function wall(low: Point[], lowZ: number, high: Point[], highZ: number, inside = false) {
    const vertices: number[] = [];
    for (let i = 0; i < low.length; i++) {
      const j = (i + 1) % low.length;
      const a = [...low[i], lowZ], b = [...low[j], lowZ];
      const c = [...high[j], highZ], d = [...high[i], highZ];
      vertices.push(...(inside ? [...a, ...c, ...b, ...a, ...d, ...c] : [...a, ...b, ...c, ...a, ...c, ...d]));
    }
    const geometry = new BufferGeometry().setAttribute("position", new Float32BufferAttribute(vertices, 3));
    geometry.computeVertexNormals();
    add(geometry, shellUV);
  }

  // Leave a wider strip of molded plastic at the contact end of the front face.
  const labelHalfWidth = 1.52;
  const labelBottom = -0.98;
  const labelTop = 1.31;
  const label = chamferedRect(-labelHalfWidth, labelBottom, labelHalfWidth, labelTop, 0.08);
  const pins = chamferedRect(-1.49, -1.61, 1.49, -0.91, 0.045);
  const grip = chamferedRect(-1.17, 1.08, 1.08, 1.56, 0.04);
  const labelZ = halfT - 0.034;
  const recessZ = -halfT + 0.05;
  face(bevelOutline, [label], halfT, true, shellUV);
  face(bevelOutline, [pins, grip], -halfT, false, shellUV);
  wall(bevelOutline, -halfT, outline, -halfT + 0.026);
  wall(outline, -halfT + 0.026, outline, halfT - 0.026);
  wall(outline, halfT - 0.026, bevelOutline, halfT);
  wall(label, labelZ, label, halfT, true);
  face(label, [], labelZ, true, (x, y) => atlas(
    LABEL_RECT.x + (x + labelHalfWidth) / (2 * labelHalfWidth) * LABEL_RECT.width,
    LABEL_RECT.y + (labelTop - y) / (labelTop - labelBottom) * LABEL_RECT.height,
  ));

  for (const recess of [pins, grip]) {
    wall(recess, -halfT, recess, recessZ, true);
    face(recess, [], recessZ, false, cavityUV);
  }
  for (let i = -8; i <= 8; i++) {
    add(new BoxGeometry(0.099, 0.61, 0.018).translate(i * 0.166, -1.28, recessZ - 0.009), pinUV);
  }
  for (let i = 0; i < 3; i++) {
    const bottom = 1.14 + i * 0.13;
    const ridge = chamferedRect(-1.08, bottom, 0.99, bottom + 0.066, 0.024);
    face(ridge, [], -halfT + 0.008, false, shellUV);
    wall(ridge, -halfT + 0.008, ridge, recessZ);
  }

  const card = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  card.computeBoundingSphere();
  return card;
}

export const cartridgeGeometry = createCardGeometry();
export const cartridgeMaterial = new MeshStandardMaterial({ color: "#ffffff", roughness: 0.82 });
