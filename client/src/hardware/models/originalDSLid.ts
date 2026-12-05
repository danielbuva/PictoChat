import * as THREE from "three";
import { barrelGeometry, profiledSlab, roundedRectContour, roundedRectShape, type FaceHeight, type FaceRecess } from "../geometry";
import { DS_DIMENSIONS } from "./dimensions";

const { depth, hingeRadius, screenWidth } = DS_DIMENSIONS;
// Both moldings meet at this perimeter, leaving the deck lip visible on either side.
export const DS_LID_WIDTH = 13.78;
// Both sets of sidewalls sit slightly left of the hinge centerline.
const sidewallOffset = 0.005;
// The hinge pocket and its knuckles share the same width on the base and lid.
export const DS_HINGE_POCKET_WIDTH = 6.398;
export const DS_LID_REAR = -0.61;
export const DS_LID_FRONT = depth - hingeRadius - 0.024;
const lidCentre = (DS_LID_FRONT + DS_LID_REAR) / 2;
export const DS_INNER_NOTCH_Z = 0.345;
// The upper lip overhangs the clearance for the pin at mid-height.
const DS_OUTER_NOTCH_Z = 0.355;
const bezelWidth = 6.98;
const bezelHeight = 5.70;
const bezelZ = 3.48;
// The bezel seat is slightly skewed relative to the LCD cutout in the molding.
const bezelSeatX = -0.005;
const bezelSeatZ = 3.479;
const bezelSeatAngle = 0.0020;
const bezelDrop = 0.111;
const rimDrop = 0.004;
// The glass and its inactive black margin extend past the active 4:3 panel.
export const DS_TOP_VISIBLE_WIDTH = screenWidth;
export const DS_TOP_VISIBLE_HEIGHT = DS_TOP_VISIBLE_WIDTH * 0.75;
const lcdWidth = 6.404;
const lcdHeight = 4.836;
const lcdRadius = 0.032;
const lcdInset = 0.014;
const bezelThickness = 0.019;
const lcdLipDepth = 0.055;
const lcdLip: Level[] = [[-0.046, 0], [-0.026, 0.005], [-0.012, 0.018], [0, lcdLipDepth]];
const bezelSeatDepth = bezelDrop + bezelThickness - 0.006;

export const DS_LID_FREE_CORNER = 0.60;
export const DS_LID_HINGE_CORNER = 0.39;
export const DS_LID_PARTING_BEVEL = 0.004;
export const DS_TOP_LCD_X = -0.005;
export const DS_TOP_LCD_Z = bezelZ;
export const DS_TOP_BEZEL_Y = -bezelDrop + 0.006;
export const DS_TOP_LCD_Y = DS_TOP_BEZEL_Y - lcdLipDepth;
export const DS_LID_BUMPERS = [
  { x: -4.370, z: DS_LID_FRONT - 0.688 }, { x: 4.372, z: DS_LID_FRONT - 0.710 },
  { x: -4.380, z: 0.496 }, { x: 4.36, z: 0.48 },
];

type Outline = (inset: number) => THREE.Vector2[];
type Level = [inset: number, drop: number, materialIndex?: number];

const rectangle = (w: number, d: number, radius: number): Outline => (inset) =>
  roundedRectContour(w - 2 * inset, d - 2 * inset, radius - inset);

const speaker = (inset: number, segments = 16) => Array.from({ length: segments }, (_, i) => {
  const angle = i * Math.PI / (segments / 2);
  return new THREE.Vector2(Math.cos(angle), Math.sin(angle)).multiplyScalar(0.067 - inset);
});

const shellShadow = 1;
const bore = 2;
const bezelLip = 3;

// Fine stipple in the silver paint, at roughly one texel per 0.1 mm.
export function dsLidGrain() {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  let seed = 179;
  for (let i = 0; i < data.length; i += 4) {
    seed = (16807 * seed) % 2147483647;
    const value = 214 + Math.round(41 * seed / 2147483647);
    data[i] = data[i + 1] = data[i + 2] = value;
    data[i + 3] = 255;
  }
  const grain = new THREE.DataTexture(data, size, size);
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
  grain.magFilter = THREE.LinearFilter;
  grain.minFilter = THREE.LinearMipmapLinearFilter;
  grain.generateMipmaps = true;
  grain.needsUpdate = true;
  return grain;
}

function recess(outline: Outline, x: number, z: number, levels: Level[], floorMaterial: number, recesses?: FaceRecess[]): FaceRecess {
  return {
    rings: levels.map(([inset, drop, materialIndex]) => ({
      outline: outline(inset).map((point) => point.add(new THREE.Vector2(x, lidCentre - z))),
      drop,
      materialIndex,
    })),
    floorMaterial,
    recesses,
  };
}

// The LCD well extends through the hidden joint between the two shell moldings.
const lcdClearance = roundedRectContour(bezelWidth, bezelHeight, 0.14)
  .map((point) => point.add(new THREE.Vector2(DS_TOP_LCD_X, lidCentre - bezelZ)));

// Both lips overhang the axle. Between them the pocket wall follows the
// exposed sleeves through the thickest part of their circular section.
function hingePocketOffset(x: number, y: number, z: number, lipZ: number) {
  const radius = 0.565;
  const tangent = Math.sqrt(Math.max(0, radius * radius - y * y));
  const across = 1 - THREE.MathUtils.smoothstep(Math.abs(x), DS_HINGE_POCKET_WIDTH / 2, DS_HINGE_POCKET_WIDTH / 2 + 0.07);
  const along = 1 - THREE.MathUtils.smoothstep(Math.abs(z - lipZ), 0.015, 0.36);
  return Math.max(0, tangent - lipZ) * across * along;
}

// Sweep both halves of the rear rim together so the parting line follows the lid outline.
function rearShoulderSweep(x: number, z: number) {
  const wing = Math.max(0, Math.abs(x) - DS_HINGE_POCKET_WIDTH / 2);
  const rear = 1 - THREE.MathUtils.smoothstep(z, DS_LID_REAR, DS_OUTER_NOTCH_Z);
  // Measure the run to the start of the hinge-side corner arc.
  const span = (DS_LID_WIDTH - DS_HINGE_POCKET_WIDTH) / 2 - DS_LID_HINGE_CORNER;
  return 0.080 * Math.min(wing / span, 1) ** 1.4 * rear;
}

// The screen sits on the level central land. The speaker wings rise gradually
// to the tangent of the side roll, with slightly more crown at the free edge.
const speakerWingHeight: FaceHeight = (x, z) => {
  const wing = Math.max(0, Math.min(Math.abs(x), 6.49) - 3.55);
  const crown = 0.0115 + 0.0024 * THREE.MathUtils.smoothstep(z, 0, DS_LID_FRONT);
  const freeEdge = THREE.MathUtils.smoothstep(z, 6.35, DS_LID_FRONT);
  return -0.024 + crown * wing * wing - 0.031 * freeEdge;
};

// The hinge-side wings turn back more steeply than the free edge. Carry that
// rise through the mating edge of both moldings so their seam stays closed.
function hingeEdgeLift(x: number, z: number) {
  const reach = Math.max(0, (-0.16 - z) / 0.45);
  const depth = 0.175 - 0.14 * THREE.MathUtils.smoothstep(Math.abs(x), 4, 6.5);
  return depth * reach * reach;
}

export const dsInnerTopHeight: FaceHeight = (x, z) => speakerWingHeight(x, z) - hingeEdgeLift(x, z);

// The LCD drops through the shell. Two short clearances in the long sides
// lie under the black bezel once the display is fitted.
const lcdSideRelief = [
  [-0.45, 0], [-0.41, 0.016], [-0.38, 0.052], [-0.35, 0.094],
  [-0.25, 0.102], [-0.05, 0.124], [0.14, 0.133], [0.33, 0.124],
  [0.38, 0.101], [0.41, 0.038], [0.45, 0],
];
function lcdWindow(inset: number) {
  const halfWidth = lcdWidth / 2 - lcdInset - inset;
  const halfHeight = lcdHeight / 2 - lcdInset - inset;
  const contour = roundedRectContour(2 * halfWidth, 2 * halfHeight, lcdRadius - lcdInset - inset);
  const window: THREE.Vector2[] = [];
  for (const [i, point] of contour.entries()) {
    window.push(point);
    const next = contour[(i + 1) % contour.length];
    if (Math.abs(next.y - point.y) < halfHeight) continue;
    const side = Math.sign(point.x);
    const direction = Math.sign(next.y - point.y);
    // The two reliefs widen toward opposite ends of the display.
    const reliefProfile = direction === side ? lcdSideRelief : [...lcdSideRelief].reverse();
    for (const [z, relief] of reliefProfile) {
      window.push(new THREE.Vector2(side * (halfWidth + relief), side * z));
    }
  }
  return window;
}

export function dsLidBezelGeometry() {
  const opening = rectangle(lcdWidth, lcdHeight, lcdRadius);
  const offset = new THREE.Vector2(bezelSeatX - DS_TOP_LCD_X, bezelZ - bezelSeatZ);
  const origin = new THREE.Vector2();
  // Keep the glass square to the LCD while the outside of the insert follows its molded seat.
  const glassRim = (inset: number) => opening(lcdInset + inset).map(p => p.sub(offset).rotateAround(origin, -bezelSeatAngle));
  const geometry = profiledSlab({
    w: bezelWidth, d: bezelHeight, t: bezelThickness, rRear: 0.12, rFront: 0.12,
    bevelBottom: 0.002, bevelTop: 0.009,
    topRecesses: [{
      // The thin insert wraps down the glass opening and follows the same slope underneath.
      rings: [
        ...lcdLip.map(([inset, drop]) => ({ outline: glassRim(inset), drop })),
        ...lcdLip.slice().reverse().map(([inset, drop]) => ({ outline: glassRim(inset), drop: drop + bezelThickness })),
      ],
      openFloor: true,
    }],
    bottomOpenings: [glassRim(lcdLip[0][0])],
    uvScale: 0.70,
  });
  // The flat mask and the narrow bevel around its window meet at a crease.
  const { position, normal } = geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    if (Math.abs(position.getY(i) - bezelThickness / 2) < 1e-5) normal.setXYZ(i, 0, 1, 0);
  }
  return geometry.rotateY(-bezelSeatAngle).translate(offset.x, -bezelThickness / 2, offset.y);
}

export function dsInnerLidGeometry(thickness: number, preview = false) {
  const window = recess(lcdWindow, DS_TOP_LCD_X, DS_TOP_LCD_Z, [...lcdLip, [0, thickness - bezelSeatDepth, shellShadow]], shellShadow);
  window.openFloor = true;
  const seatOutline = rectangle(bezelWidth + 0.15, bezelHeight + 0.15, 0.185);
  const origin = new THREE.Vector2();
  const seat = recess(inset => seatOutline(inset).map(p => p.rotateAround(origin, bezelSeatAngle)), bezelSeatX, bezelSeatZ,
    [[0, 0], [0.022, 0.004], [0.042, 0.018, bezelLip], [0.052, 0.04, shellShadow],
      [0.061, 0.089, shellShadow], [0.074, 0.101, shellShadow], [0.077, bezelSeatDepth, shellShadow]],
    shellShadow, [window]);
  const bumpers = DS_LID_BUMPERS.map(({ x, z }) => recess(rectangle(0.400, 0.400, 0.072), x, z,
    [[0, 0], [0.008, rimDrop, bezelLip], [0.018, 0.028, shellShadow]], shellShadow));
  const speakers: FaceRecess[] = [];
  for (const side of [-1, 1]) {
    for (let row = 0; row < 4; row++) {
      for (let column = 0; column < 7; column++) {
        const x = (side < 0 ? -5.042 : 5.022) + (column - 3) * 0.330;
        const z = (side < 0 ? 1.819 : 1.803) + (row - 1.5) * 0.460;
        speakers.push(recess(inset => speaker(inset, preview ? 8 : 16), x, z,
          preview ? [[0.015, 0]] : [[0, 0], [0.015, 0.006], [0.026, 0.012], [0.035, 0.018, shellShadow],
            [0.042, 0.028, shellShadow], [0.044, 0.081, bore]], bore));
      }
    }
  }

  // Build the interior face upwards for the recesses, then turn it towards the deck.
  const geometry = profiledSlab({
    preview,
    w: DS_LID_WIDTH, d: DS_LID_FRONT - DS_LID_REAR, t: thickness,
    uvScale: 0.70,
    rRear: DS_LID_FREE_CORNER, rFront: DS_LID_HINGE_CORNER,
    sideRelief: (_z, x) => Math.sign(x) * sidewallOffset,
    bevelBottom: DS_LID_PARTING_BEVEL, bevelTop: 0.160, topRoll: [0.43, 0.36, 0.47],
    ellipticalRollCorners: true,
    frontNotch: { width: DS_HINGE_POCKET_WIDTH - 0.012, depth: DS_INNER_NOTCH_Z - DS_LID_REAR, corner: 0.033, cornerSegments: 5, topFlare: [0.010, 0.118] },
    topRecesses: [seat, ...bumpers, ...speakers], bottomOpenings: [window.rings[window.rings.length - 1].outline],
    depthProfile: {
      axis: "x",
      sections: [-1, 1].flatMap(side => [3.55, 4.3, 5, 5.7, 6.2, 6.49].map(x => side * x)).sort((a, b) => a - b),
      crossSections: [6.85, -0.16, -0.30, -0.44, -0.54].map(z => lidCentre - z),
      preserveNormals: true, planarPocketNormals: true,
      height: (y, z, x) => y + speakerWingHeight(x, lidCentre - z)
        * THREE.MathUtils.smoothstep(y, -thickness / 2, -thickness / 2 + 0.065)
        - hingeEdgeLift(x, lidCentre - z),
    },
  });
  if (preview) geometry.userData.previewLockMaterial = bore;
  const { position, normal, uv } = geometry.attributes;
  const tangentNormal = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    const z = position.getZ(i);
    const x = position.getX(i);
    const lidZ = lidCentre - z;
    const drop = thickness / 2 + dsInnerTopHeight(x, lidZ) - position.getY(i);
    if (Math.abs(drop) < 0.00001) {
      const dx = (dsInnerTopHeight(x + 0.001, lidZ) - dsInnerTopHeight(x - 0.001, lidZ)) / 0.002;
      const dz = (dsInnerTopHeight(x, lidZ + 0.001) - dsInnerTopHeight(x, lidZ - 0.001)) / 0.002;
      tangentNormal.set(-dx, 1, dz).normalize();
      normal.setXYZ(i, tangentNormal.x, tangentNormal.y, tangentNormal.z);
    }
    uv.setXY(i, uv.getX(i) - 0.70 * drop * normal.getX(i), uv.getY(i) + 0.70 * drop * normal.getZ(i));
    const closedY = -DS_DIMENSIONS.lidThickness / 2 + thickness / 2 - position.getY(i);
    position.setZ(i, z - rearShoulderSweep(x, lidZ) - hingePocketOffset(x, closedY, lidZ, DS_INNER_NOTCH_Z));
  }
  return geometry.rotateX(Math.PI);
}

// The two shallow wing planes meet the level center along longitudinal molding breaks.
const wingStart = 3.6025;
const wingSlope = 0.100;
const shoulderBlend = 0.36; // Half-width of the tangent blend at each molding break.
const wingFraction = (x: number) => THREE.MathUtils.clamp((Math.abs(x) - wingStart + shoulderBlend) / (2 * shoulderBlend), 0, 1);
export const dsOuterTopHeight: FaceHeight = (x) => {
  const offset = Math.abs(x) - wingStart;
  if (offset <= -shoulderBlend) return -0.04;
  const run = offset >= shoulderBlend ? offset : (offset + shoulderBlend) ** 2 / (4 * shoulderBlend);
  return -0.04 - wingSlope * run;
};

export function dsOuterLidGeometry(thickness: number, preview = false) {
  const lidDepth = DS_LID_FRONT - DS_LID_REAR;
  // Measure between the exposed barrel and the middle of the drafted free edge.
  const badgeZ = THREE.MathUtils.lerp(-0.55, DS_LID_FRONT - 0.055, 0.84);
  const badgeFloor = 0.019;
  const badge = recess(rectangle(2.594, 0.62, 0.30), 0, badgeZ,
    [[0, 0], [0.027, badgeFloor, shellShadow]], 2);

  // Work with the hinge at +Z for the clearance. Keep the lower parting line level
  // while the top and its bevel descend together toward the ends of the shell.
  const bevel = 0.15;
  const geometry = profiledSlab({
    preview,
    w: DS_LID_WIDTH, d: lidDepth, t: thickness,
    rRear: DS_LID_FREE_CORNER, rFront: DS_LID_HINGE_CORNER,
    sideRelief: (_z, x) => -Math.sign(x) * sidewallOffset, // The outer molding turns about Y below.
    bevelBottom: 0.016, bevelTop: bevel, straightSegments: 14, sidewallSegments: 8, uvScale: 0.70,
    // The front and sides draw in above the seam. At the back the shoulders extend toward the pin.
    wallDraft: [0.075, 0.095, -0.008], topRoll: [0.115, 0.275, 0.19], ellipticalRollCorners: true,
    frontNotch: { width: DS_HINGE_POCKET_WIDTH, depth: DS_OUTER_NOTCH_Z - DS_LID_REAR, corner: DS_LID_WIDTH * 0.002,
      cornerSegments: 5, topFlare: [0.010, 0.028] },
    topRecesses: [badge], bottomOpenings: [lcdClearance],
    depthProfile: {
      axis: "x", sections: [-1, 1].flatMap(side =>
        [-shoulderBlend, -shoulderBlend / 2, 0, shoulderBlend / 2, shoulderBlend, 1, 2, 3].map(dx => side * (wingStart + dx))).sort((a, b) => a - b),
      crossSections: [-0.16, -0.30, -0.44, -0.54].map(z => lidCentre - z),
      preserveNormals: true,
      height: (y, z, x) => y + dsOuterTopHeight(x, lidCentre - z)
        * THREE.MathUtils.clamp((y + thickness / 2) / (thickness - bevel), 0, 1)
        + hingeEdgeLift(x, lidCentre - z) * (1 - THREE.MathUtils.smoothstep(y, -thickness / 2, 0)),
    },
  }).rotateY(Math.PI);

  const { position, normal, uv } = geometry.attributes;
  const colors = new Float32Array(position.count * 3);
  const faceNormal = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const wing = wingFraction(x);
    const y = position.getY(i);
    const z = lidCentre + position.getZ(i);
    const top = thickness / 2 + dsOuterTopHeight(x, z);
    // Keep the broad field and the blank badge floor planar up to their edge rolls.
    const drop = top - y;
    const closedY = y + (DS_DIMENSIONS.lidThickness - thickness) / 2;
    position.setZ(i, position.getZ(i) + rearShoulderSweep(x, z) + hingePocketOffset(x, closedY, z, DS_OUTER_NOTCH_Z));
    if (Math.abs(drop) < 0.0001 || Math.abs(drop - badgeFloor) < 0.0001) {
      const slope = wingSlope * Math.sign(x) * wing;
      faceNormal.set(slope, 1, 0).normalize();
      normal.setXYZ(i, faceNormal.x, faceNormal.y, faceNormal.z);
    }
    // Let the satin panel tone fade into the common finish around the sidewall.
    const tone = 1 - 0.25 * (1 - wing) * Math.max(0, normal.getY(i)) ** 2;
    colors.fill(tone, i * 3, i * 3 + 3);
    // Carry the planar grain around the roll and down the drafted walls.
    uv.setXY(i, uv.getX(i) - 0.70 * drop * normal.getX(i), uv.getY(i) + 0.70 * drop * normal.getZ(i));
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return geometry;
}

export function dsLidGlassGeometry() {
  const shape = roundedRectShape(lcdWidth - 2 * lcdInset, lcdHeight - 2 * lcdInset, lcdRadius - lcdInset);
  return new THREE.ShapeGeometry(shape, 8).rotateX(-Math.PI / 2);
}

export function dsLidBumperGeometry() {
  return profiledSlab({
    w: 0.382, d: 0.382, t: 0.045, rRear: 0.058, rFront: 0.058, bevelBottom: 0.004, bevelTop: 0.012,
    top: (u, v) => 0.006 * (1 - THREE.MathUtils.smoothstep(Math.max(Math.abs(u), Math.abs(v)), 0.44, 0.74)),
  }).translate(0, -0.016, 0);
}

export function dsHingeKnuckleGeometry(radius: number, length: number, covered: boolean) {
  const endRound = length < 0.85 ? 0.025 : 0.012;
  const geometry = barrelGeometry(radius, length, endRound, endRound);
  const direction = covered ? -1 : 1;
  const { position, normal } = geometry.attributes;
  const tangentNormal = new THREE.Vector3();
  const flattening = 0.018;
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i);
    const face = Math.max(0, -direction * y / radius);
    // Transform the lathe normals with the flattened arc to keep its seam smooth.
    const slope = 1 - 5 * flattening * face ** 4 / radius;
    position.setY(i, y + direction * flattening * face ** 5);
    tangentNormal.set(normal.getX(i), normal.getY(i) / slope, normal.getZ(i)).normalize();
    normal.setXYZ(i, tangentNormal.x, tangentNormal.y, tangentNormal.z);
  }
  return geometry;
}

// The inboard portion of the long knuckle has a return on both sides of
// the hinge. Its upper edge tucks beneath the lip of the outer lid.
export function dsHingeReturn(length: number, preview = false) {
  const joinZ = DS_OUTER_NOTCH_Z + 0.12;
  const joinY = DS_DIMENSIONS.lidThickness / 2 + dsOuterTopHeight(0, joinZ) - 0.015;
  const section = new THREE.Shape();
  section.moveTo(-0.616, 0.010);
  section.bezierCurveTo(-0.616, 0.32, -0.36, 0.556, -0.13, 0.555);
  section.bezierCurveTo(0.07, 0.555, 0.12, 0.416, 0.26, 0.418);
  section.bezierCurveTo(0.40, 0.418, 0.40, joinY, joinZ, joinY);
  section.lineTo(joinZ, joinY - 0.045);
  section.bezierCurveTo(0.42, joinY - 0.045, 0.39, 0.374, 0.26, 0.374);
  section.bezierCurveTo(0.12, 0.374, 0.05, 0.515, -0.13, 0.515);
  section.bezierCurveTo(-0.35, 0.516, -0.578, 0.29, -0.578, 0.010);
  section.closePath();
  return hingeSkin(section, length, preview);
}

function hingeSkin(section: THREE.Shape, length: number, preview: boolean) {
  return new THREE.ExtrudeGeometry(section, {
    depth: length - 0.012, bevelThickness: 0.006, bevelSize: 0.004, bevelSegments: preview ? 1 : 3, curveSegments: preview ? 4 : 16,
  }).translate(0, 0, -(length - 0.012) / 2).rotateY(-Math.PI / 2);
}

// The inside skin of the lid wraps over the wide left knuckle and the narrow right collar.
export function dsHingeCover(length: number, preview = false) {
  const returnZ = DS_INNER_NOTCH_Z + 0.15;
  const faceY = -DS_DIMENSIONS.lidThickness / 2 - dsInnerTopHeight(0, returnZ);
  const section = new THREE.Shape();
  section.moveTo(returnZ, faceY + 0.012);
  section.bezierCurveTo(0.40, faceY + 0.012, 0.38, -0.542, 0.29, -0.542);
  section.bezierCurveTo(0.08, -0.542, -0.04, -0.595, -0.145, -0.590);
  section.bezierCurveTo(-0.40, -0.588, -0.575, -0.36, -0.603, -0.170);
  section.quadraticCurveTo(-0.611, -0.080, -0.605, 0.013);
  section.lineTo(-0.577, 0.013);
  section.bezierCurveTo(-0.594, -0.25, -0.39, -0.549, -0.14, -0.554);
  section.bezierCurveTo(0.04, -0.558, 0.16, -0.508, 0.29, -0.506);
  section.bezierCurveTo(0.40, -0.506, 0.42, faceY + 0.045, returnZ, faceY + 0.045);
  section.closePath();
  return hingeSkin(section, length, preview);
}
