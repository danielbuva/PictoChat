import * as THREE from "three";
import { conformToFace, profiledSlab, roundedRectContour, roundedRectShape, type FaceHeight, type FaceRecess } from "../geometry";
import { DSI_XL_DIMENSIONS } from "./dimensions";

const { width, depth, hingeRadius, screenWidth, topScreenZ } = DSI_XL_DIMENSIONS;
const front = depth - hingeRadius;
export const XL_INNER_REAR = hingeRadius + 0.015;
const lidDepth = front - XL_INNER_REAR;
const centre = (front + XL_INNER_REAR) / 2;
const lipReach = 0.125;
const hingeLipReach = 0.040;
const lipRise = 0.058;
const plugDrop = 0.0013;
// A short outer turn, a narrow ledge, then a shallow bevel into the flat face.
const lipProfile = [
  [0, 0], [0.035, 0.45], [0.14, 0.74], [0.59, 0.79],
  [0.67, 0.80], [0.80, 0.94], [0.92, 0.995], [1, 1],
] as const;
export const XL_HINGE_SEAM_X = width * 0.372 + 0.19;
export const XL_LID_OUTLINE = {
  rRear: 0.045, rFront: 1.025,
  rearEndRelief: { startX: XL_HINGE_SEAM_X, depth: 0.158 },
};
export const XL_LCD_Z = topScreenZ + 0.200;
export const XL_LCD_DROP = 0.032;
// The cover glass extends just beyond the active 4:3 LCD.
const lcdBorder = 0.090;
const windowWidth = screenWidth + 2 * lcdBorder;
const windowHeight = screenWidth * 0.75 + 2 * lcdBorder;
const windowInset = 0.022;

export function xlCoverGlass() {
  return new THREE.ShapeGeometry(roundedRectShape(windowWidth - 2 * windowInset,
    windowHeight - 2 * windowInset, 0.085 - windowInset), 10).rotateX(-Math.PI / 2);
}

// Sample the same molded section used by the lid mesh for surface-mounted trim.
// The field carrying the screen, speakers, and screw plugs is planar.
export const xlLidHeight: FaceHeight = (x, z) => {
  const radius = XL_LID_OUTLINE.rFront;
  const dx = Math.abs(x) - (width / 2 - radius);
  const dz = z - (front - radius);
  const distance = Math.hypot(Math.max(0, dx), Math.max(0, dz));
  const back = XL_INNER_REAR + (Math.abs(x) > XL_HINGE_SEAM_X ? XL_LID_OUTLINE.rearEndRelief.depth : 0);
  const inside = radius - (distance + Math.min(0, Math.max(dx, dz)));
  const fraction = Math.max(0, Math.min(inside / lipReach, (z - back) / hingeLipReach));
  for (let i = 1; i < lipProfile.length; i++) {
    const [end, rise] = lipProfile[i];
    if (fraction > end) continue;
    const [start, previous] = lipProfile[i - 1];
    return lipRise * (THREE.MathUtils.lerp(previous, rise, (fraction - start) / (end - start)) - 1);
  }
  return 0;
};

type Contour = (inset: number) => THREE.Vector2[];
type Section = [inset: number, drop: number, material?: number];
const rectangle = (w: number, d: number, r: number): Contour => inset =>
  roundedRectContour(w - 2 * inset, d - 2 * inset, r - inset);
const bore: Contour = inset => Array.from({ length: 24 }, (_, i) => {
  const angle = i * Math.PI / 12;
  return new THREE.Vector2(Math.cos(angle), Math.sin(angle)).multiplyScalar(0.070 - inset);
});

// The slab is built facing up, then turned about Z to face the deck.
function pocket(contour: Contour, x: number, z: number, sections: Section[], floorMaterial: number, recesses?: FaceRecess[]): FaceRecess {
  return {
    rings: sections.map(([inset, drop, materialIndex]) => ({
      outline: contour(inset).map(point => point.set(point.x - x, point.y + z - centre)),
      drop, materialIndex,
    })),
    floorMaterial, recesses,
  };
}

export function xlInsidePlate(thickness: number) {
  const seam = 1, dark = 2, mask = 3, plug = 4, rim = 5;
  const lcd = pocket(rectangle(windowWidth, windowHeight, 0.085), 0, XL_LCD_Z,
    [[0, 0], [0.008, 0.004], [windowInset, XL_LCD_DROP, dark]], mask);
  const bezel = pocket(rectangle(9.27, 7.064, 0.25), 0, XL_LCD_Z,
    [[0, 0], [0.004, 0.001], [0.008, 0.003, seam], [0.013, 0]], 0, [lcd]);
  const recesses = [bezel];
  for (const side of [-1, 1]) {
    for (const z of [front - 0.82, front - depth * 0.8344]) {
      recesses.push(pocket(rectangle(0.395, 0.395, 0.092), side * width * 0.395, z,
        [[0, 0], [0.005, 0.002, seam], [0.012, 0.002], [0.019, plugDrop]], 0));
    }
    for (let row = -1; row <= 1; row++) {
      const count = row === 0 ? 3 : 2;
      for (let col = 0; col < count; col++) {
        const x = side * width * 0.39 + (col - (count - 1) / 2) * 0.38;
        recesses.push(pocket(bore, x, front - depth * 0.504 + row * 0.33,
          [[0, 0], [0.006, 0.008], [0.010, 0.026, seam], [0.012, 0.072, dark]], dark));
      }
    }
  }
  const plate = profiledSlab({
    w: width, d: lidDepth, t: thickness, ...XL_LID_OUTLINE,
    bevelBottom: 0.006, bevelTop: lipRise, topRoll: [lipReach, hingeLipReach, lipReach],
    topRollProfile: lipProfile, ellipticalRollCorners: true,
    wallBandMaterial: y => y < thickness / 2 - lipRise ? plug : y < thickness / 2 - lipRise * 0.20 ? rim : 0,
    topRecesses: recesses, straightSegments: 8, sidewallSegments: 4,
  });
  // Return the buried center wall into the rotating barrel. Leave the visible
  // edge and the cutaways over the two stationary caps at their own stations.
  const { position, normal } = plate.attributes;
  for (let i = 0; i < position.count; i++) {
    const z = position.getZ(i);
    if (z > -lidDepth / 2 + 0.015 || Math.abs(position.getX(i)) > XL_HINGE_SEAM_X + 0.001) continue;
    const blend = THREE.MathUtils.smoothstep(thickness / 2 - position.getY(i), thickness * 0.52, thickness * 0.96);
    position.setZ(i, z - 0.085 * blend);
    position.setX(i, position.getX(i) * (1 - 0.008 * blend));
  }
  plate.computeVertexNormals();
  // Prevent normals on pocket walls from shading the broad flat lands.
  for (let i = 0; i < position.count; i++) {
    const drop = thickness / 2 - position.getY(i);
    if (Math.abs(drop) < 0.0001 || Math.abs(drop - plugDrop) < 0.0001) normal.setXYZ(i, 0, 1, 0);
  }
  return plate.rotateZ(Math.PI);
}

// The polished skin and its carrier meet the barrel along one straight joint.
// The deeper end clearances belong to the inside molding.
export function xlOuterLid(thickness: number, surface: FaceHeight) {
  const back = hingeRadius + 0.060;
  const panelCentre = (front + back) / 2;
  const outline = { w: width, d: front - back, rRear: 0.27, rFront: XL_LID_OUTLINE.rFront };
  const cameraX = width / 2 - 2.10;
  const cameraZ = front - 1.85;
  const glass = 1, lens = 2, lamp = 3, seam = 4, frame = 5;
  const glassDrop = 0.025;
  function windowPocket(x: number, sections: [radius: number, drop: number, material?: number][], floorMaterial: number): FaceRecess {
    return {
      rings: sections.map(([radius, drop, materialIndex]) => ({
        outline: Array.from({ length: 80 }, (_, i) => {
          const angle = i * Math.PI / 40;
          return new THREE.Vector2(x + radius * Math.cos(angle), cameraZ - panelCentre + radius * Math.sin(angle));
        }),
        drop, materialIndex,
      })),
      floorMaterial,
    };
  }
  const camera = windowPocket(cameraX, [
    [0.763, 0], [0.755, 0.003], [0.737, 0.017], [0.725, 0.017], [0.719, glassDrop, seam],
  ], glass);
  // The convex optic sits just beneath the flat cover window.
  camera.recesses = [windowPocket(cameraX,
    [[0.135, 0], [0.124, 0.032, glass], [0.095, 0.025, lens], [0.046, 0.018, lens]], lens)];
  const indicator = windowPocket(cameraX + 1.25, [
    [0.073, 0], [0.070, 0.004], [0.068, 0.026, seam],
  ], lamp);
  // The polished cover and its carrier share one tangent around the edge.
  // A shallow roll carries the gloss into the hairline above the carrier.
  const rise = 0.095;
  const tangentY = thickness / 2 - rise;
  const panel = profiledSlab({
    ...outline, t: thickness, bevelBottom: 0.006, bevelTop: rise,
    topRoll: [0.18, 0.25, 0.19], ellipticalRollCorners: true, straightSegments: 16,
    wallBandMaterial: y => y < tangentY + rise * 0.26 ? frame : y < tangentY + rise * 0.50 ? seam : 0,
    // The carrier underside is visible through the end-knuckle clearances.
    bottomFaceMaterialIndex: seam,
    topRecesses: [camera, indicator], offset: (x, z) => surface(x, z + panelCentre),
  }).translate(0, 0, panelCentre - centre);
  // The glass cutouts share vertices with the painted face. Keep the flat
  // field tangent to the top of the roll all the way to each opening.
  const { position, normal } = panel.attributes;
  for (let i = 0; i < position.count; i++) {
    const y = thickness / 2 + surface(position.getX(i), position.getZ(i) + centre);
    const drop = y - position.getY(i);
    if (Math.abs(drop) < 0.0001 || Math.abs(drop - glassDrop) < 0.0001) normal.setXYZ(i, 0, 1, 0);
  }
  return panel;
}

export function xlEdgeInsert(side: number, surface: FaceHeight) {
  const x = side * (width / 2 - 0.182);
  const z = XL_LCD_Z - (front - 1.44);
  // The narrow insert follows the roll across its width.
  const geometry = profiledSlab({
    w: 0.214, d: 0.93, t: 0.010, rRear: 0.060, rFront: 0.060,
    bevelBottom: 0.001, bevelTop: 0.003, topRoll: [0.012, 0.012], topRollMaterialIndex: 1, straightSegments: 12,
    top: () => 0,
  });
  return conformToFace(geometry, surface, x, z).translate(x, -0.001, z);
}
