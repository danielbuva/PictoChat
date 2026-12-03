import * as THREE from "three";
import { buttonGeometry, canvasTexture, luminance, moldedCap, profiledSlab, roundedCrossShape, roundedRectShape, type FaceHeight, type FaceRecess } from "../geometry";
import { DS_DIMENSIONS } from "./dimensions";

const { width, depth, hingeRadius } = DS_DIMENSIONS;
const baseCentre = depth / 2 - hingeRadius;
const front = depth - hingeRadius;
const screenPanelWidth = 7.02;
const screenPanelRear = 0.20;
const screenPanelFront = 6.09;
const screenPanelDrop = 0.017;
const screenDrop = 0.061;
const frontSlotDrop = 0.075;

export const DS_FRONT_CORNER = 0.433;
export const DS_FRONT_CORNER_DEPTH = 0.755;
export const DS_TOUCH_WIDTH = 6.238;
export const DS_TOUCH_HEIGHT = 4.70;
// Keep the hinge-side lip without masking the published 256 × 192 active area.
const touchRearLip = 0.055;
const touchFrontLip = 0.025;
export const DS_TOUCH_ACTIVE_AREA = {
  width: DS_DIMENSIONS.screenWidth,
  height: DS_DIMENSIONS.screenWidth * 0.75,
  offsetZ: (touchRearLip - touchFrontLip) / 2,
};

export const DS_CONTROLS = {
  side: 5.62,
  powerX: -5.635,
  dpadX: -5.636,
  dpadZ: 2.971,
  dpadSize: 2.25,
  actionZ: 3.023,
  actionSpacing: 0.792,
  actionRadius: 0.366,
  smallZ: 0.89,
  smallSpacing: 1.144,
  powerZ: 0.836,
  micX: -3.093,
  ledX: 2.66,
  ledSpacing: 0.37,
  frontZ: front - 0.52,
  screenX: -0.01,
  screenZ: 2.73,
  screenBorder: 0.018,
};

const ramp = THREE.MathUtils.smoothstep;
const positive = (x: number) => Math.max(0, x);

/** The side pockets blend into the shoulder where the rail falls below the pocket floor. */
function moldingHeight(x: number, z: number) {
  const distance = Math.abs(x);
  const side = distance - (x < 0 ? 0.034 : 0.012) * ramp(distance, 6.42, 7.21);
  const camber = 0.0121 * positive(side - 3.5) ** 2;
  const shoulder = 0.25 * positive(side - 6.39) ** 2;
  const sideRoll = 0.63 * positive(side - 7.13) + (x < 0 ? 0.43 : 0.51) * positive(side - 7.20);
  // The left and right inserts have slightly staggered ends.
  const endDistance = Math.min(z - (x < 0 ? 0.211 : 0.257), (x < 0 ? 6.066 : 6.079) + 0.0042 * x - z);
  const cornerEase = 0.053 * (1 - ramp(endDistance, -0.01, 0.155));
  const flank = side - cornerEase + 0.0053 * Math.sign(x) * (z - 1);
  // A narrow molded wall opens onto a shallow fillet along the well floor.
  const wall = 0.88 * ramp(flank, 3.905, 4.045) + 0.12 * ramp(flank, 3.835, 4.145);
  const endBlend = 0.70 * ramp(endDistance, -0.016, 0.016) + 0.30 * ramp(endDistance, -0.092, 0.092);
  const panel = (x < 0 ? 0.141 : 0.139) * wall * endBlend;
  const sweep = THREE.MathUtils.clamp(x / 3.45, -1, 1);
  const fromFront = z - front;
  const chinStart = -0.77 + 0.025 * sweep;
  const t = THREE.MathUtils.clamp((fromFront - chinStart) / (0.19 - chinStart), 0, 1);
  const chin = (0.605 - 0.064 * sweep - 0.064 * ramp(side, 5, 6.75)) * (1 - Math.sqrt(1 - t * t))
    + (0.031 - 0.024 * sweep) * ramp(fromFront, -0.105, -0.005);
  // Wrap the roll around an elliptical corner. The straight side and front
  // sections already contribute their own curvature along each axis.
  const u = positive(side - 6.45) / 0.645;
  const v = positive(fromFront + 0.71) / 0.585;
  const corner = 0.97 * (positive(Math.hypot(u, v) - 1) ** 2 - positive(u - 1) ** 2 - positive(v - 1) ** 2);
  const rearRoll = (0.62 + 0.10 * sweep) * positive(-0.19 - z) ** 2 * ramp(side, 2.8, 3.25);
  const drop = camber + Math.max(shoulder, panel) + sideRoll + chin + corner + rearRoll;
  // Approach the join with the lower housing tangentially at the corners.
  const limit = 0.686;
  return drop < limit ? -drop : -limit - 0.046 * (1 - Math.exp(-(drop - limit) / 0.046));
}

/** The shared silver/black parting line drops under the swept side flanks. */
export function dsDeckJointDrop(x: number) {
  // The central cartridge roof forms a slightly higher land in the front lip.
  return 0.09 + 0.23 * ramp(Math.abs(x), 5.90, 7.24);
}

// The four circular bores share a shallow cross-shaped seat in the right panel.
const actionWellRadius = 0.480;
const actionWellBevel = 0.046;
const actionWellDrop = 0.025;
export const dsInnerBottomHeight: FaceHeight = (x, z) => {
  const dx = Math.abs(x - DS_CONTROLS.side);
  const dz = Math.abs(z - DS_CONTROLS.actionZ);
  const armDistance = Math.hypot(positive(Math.max(dx, dz) - DS_CONTROLS.actionSpacing), Math.min(dx, dz));
  const actionDrop = actionWellDrop * (1 - ramp(armDistance, actionWellRadius - actionWellBevel, actionWellRadius));
  const onScreenPanel = Math.abs(x) < screenPanelWidth / 2 && z >= screenPanelRear && z <= screenPanelFront;
  return moldingHeight(x, z) - (onScreenPanel ? screenPanelDrop : actionDrop);
};

export const DS_TOUCH_Y = dsInnerBottomHeight(DS_CONTROLS.screenX, DS_CONTROLS.screenZ) - screenDrop + 0.002;

export function dsTouchSurround(preview = false) {
  const outer = roundedRectShape(DS_TOUCH_WIDTH + 0.068, DS_TOUCH_HEIGHT + 0.068, 0.12);
  const inner = roundedRectShape(DS_TOUCH_ACTIVE_AREA.width + 0.070, DS_TOUCH_HEIGHT - touchRearLip - touchFrontLip,
    0.076, 0.076, [0, DS_TOUCH_ACTIVE_AREA.offsetZ]);
  outer.holes.push(inner);
  return new THREE.ExtrudeGeometry(outer, {
    depth: 0.018, bevelThickness: 0.004, bevelSize: 0.005, bevelSegments: preview ? 1 : 3, curveSegments: preview ? 3 : 16,
  }).rotateX(Math.PI / 2);
}

export function dsActionX(dx: number) {
  return DS_CONTROLS.side + dx * DS_CONTROLS.actionSpacing;
}

type Outline = (inset: number) => THREE.Vector2[];
type Level = [inset: number, drop: number, materialIndex?: number];

function recess(outline: Outline, x: number, z: number, levels: Level[], floorMaterial = 0, recesses?: FaceRecess[]): FaceRecess {
  return {
    rings: levels.map(([inset, drop, materialIndex]) => ({
      outline: outline(inset).map((point) => point.add(new THREE.Vector2(x, z - baseCentre))),
      drop,
      materialIndex,
    })),
    floorMaterial,
    recesses,
  };
}

function outline(of: THREE.Shape) {
  // Omit the end of each curve, so adjacent rings have corresponding vertices
  // even when absarc inserts a zero-length connector at a rounded corner.
  return of.curves.flatMap((curve) => {
    if (curve.getLength() < 1e-6) return [];
    const samples = curve instanceof THREE.LineCurve ? 1 : 10;
    return Array.from({ length: samples }, (_, i) => curve.getPoint(i / samples));
  });
}

const rectangle = (w: number, d: number, radius: number): Outline => (inset) =>
  outline(roundedRectShape(w - 2 * inset, d - 2 * inset, radius - inset));

const circle = (r: number): Outline => (inset) =>
  Array.from({ length: 40 }, (_, i) => {
    const angle = i * Math.PI / 20;
    return new THREE.Vector2(Math.cos(angle) * (r - inset), Math.sin(angle) * (r - inset));
  });

/** Four bowed arms with eased tips and rounded roots. */
function dpadShape(span: number, armWidth: number) {
  const a = armWidth / 2;
  const halfSpan = span / 2;
  const root = 0.087;
  const shape = new THREE.Shape();
  shape.moveTo(a, a + root);
  for (let turn = 0; turn < 4; turn++) {
    const angle = turn * Math.PI / 2;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const point = (x: number, y: number): [number, number] => [x * cos - y * sin, x * sin + y * cos];
    const tip = halfSpan;
    shape.lineTo(...point(a, tip - 0.17));
    shape.quadraticCurveTo(...point(a, tip - 0.076), ...point(a - 0.10, tip - 0.05));
    shape.quadraticCurveTo(...point(0, tip + 0.05), ...point(-a + 0.10, tip - 0.05));
    shape.quadraticCurveTo(...point(-a, tip - 0.076), ...point(-a, tip - 0.17));
    shape.lineTo(...point(-a, a + root));
    shape.quadraticCurveTo(...point(-a, a), ...point(-a - root, a));
  }
  return shape;
}

const dpadArm = 0.667;

function seatCap(geometry: THREE.BufferGeometry, x: number, z: number) {
  const half = 0.05;
  const slope = (dsInnerBottomHeight(x + half, z) - dsInnerBottomHeight(x - half, z)) / (2 * half);
  return geometry.applyMatrix4(new THREE.Matrix4().makeShear(slope, 0, 0, 0, 0, 0));
}

export function dsActionCap(dx: number, dz: number) {
  const { actionRadius, actionZ, actionSpacing } = DS_CONTROLS;
  // A small retaining flange sits below the face of the control well.
  const flange = 0.008;
  const geometry = buttonGeometry(actionRadius - flange, 0.25, 0.016, 0.022,
    { height: 0.13, inset: -flange, bevel: 0.012 });
  return seatCap(geometry, dsActionX(dx), actionZ + dz * actionSpacing);
}

export function dsDpadCap() {
  const size = DS_CONTROLS.dpadSize;
  const height = 0.2;
  const bevel = 0.019;
  const samples = 160;
  const positions: number[] = [];
  const indices: number[] = [];
  const contour = (inset: number) => dpadShape(size - 2 * inset, dpadArm - 2 * inset).getSpacedPoints(samples).slice(0, samples);
  const relief = (x: number, z: number) => {
    const r = Math.hypot(x, z);
    const centre = -0.035 * (1 - ramp(r, 0.018, 0.34));
    const across = Math.min(Math.abs(x), Math.abs(z)) / (dpadArm / 2);
    const along = Math.max(Math.abs(x), Math.abs(z));
    const arc = along - (0.73 + 0.067 * (1 - across ** 2));
    const groove = -0.0025 * Math.exp(-((arc / 0.045) ** 2));
    return centre + groove * (1 - THREE.MathUtils.smoothstep(across, 0.81, 1));
  };

  const ring = (points: THREE.Vector2[], y: number, scale = 1) => {
    const start = positions.length / 3;
    for (const point of points) {
      const x = point.x * scale;
      const z = point.y * scale;
      positions.push(x, y + relief(x, z) * (y / height) ** 3, z);
    }
    if (start === 0) return;
    const previous = start - samples;
    for (let i = 0; i < samples; i++) {
      const next = (i + 1) % samples;
      indices.push(previous + i, start + i, previous + next, previous + next, start + i, start + next);
    }
  };
  ring(contour(0.012), 0);
  ring(contour(0), 0.018);
  for (let i = 0; i <= 6; i++) {
    const angle = i * Math.PI / 12;
    ring(contour(bevel * (1 - Math.cos(angle))), height - bevel + bevel * Math.sin(angle));
  }
  const top = contour(bevel);
  // Nested rings keep the thumb contour watertight across the arm roots.
  for (let i = 1; i < 44; i++) ring(top, height, 1 - i / 44);
  const centre = positions.length / 3;
  positions.push(0, height + relief(0, 0), 0, 0, 0, 0);
  for (let i = 0; i < samples; i++) {
    const next = (i + 1) % samples;
    indices.push(centre - samples + i, centre, centre - samples + next, i, next, centre + 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return seatCap(geometry, DS_CONTROLS.dpadX, DS_CONTROLS.dpadZ);
}

const smallWidth = 0.934;
const smallDepth = 0.394;
const powerWidth = 0.99;

/** SELECT curves around its left end; START mirrors it around the gap. */
function smallShape(w: number, d: number, direction: number) {
  const shape = new THREE.Shape();
  const a = w / 2;
  const r = d / 2;
  const corner = 0.008;
  shape.moveTo(direction * (a - r), -r);
  shape.lineTo(-direction * (a - corner), -r);
  shape.quadraticCurveTo(-direction * a, -r, -direction * a, -r + corner);
  shape.lineTo(-direction * a, r - corner);
  shape.quadraticCurveTo(-direction * a, r, -direction * (a - corner), r);
  shape.lineTo(direction * (a - r), r);
  shape.absarc(direction * (a - r), 0, r, Math.PI / 2, -Math.PI / 2, direction > 0);
  return shape;
}

export function dsSmallCap(direction: number) {
  const bevel = 0.012;
  const cap = moldedCap(smallShape(smallWidth - 2 * bevel, smallDepth - 2 * bevel, direction),
    smallWidth, smallDepth, 0.112, bevel);
  // The key narrows from its captive skirt to its exposed face. The outer
  // rounded end stays in place while the square end recedes from its mate.
  const position = cap.attributes.position;
  for (let i = 0; i < position.count; i++) {
    const taper = ramp(position.getY(i), 0.015, 0.085);
    const x = position.getX(i);
    position.setX(i, x + (direction * smallWidth / 2 - x) * 0.034 * taper);
    position.setZ(i, position.getZ(i) * (1 - 0.10 * taper));
  }
  cap.computeVertexNormals();
  return seatCap(cap, DS_CONTROLS.side + direction * DS_CONTROLS.smallSpacing / 2, DS_CONTROLS.smallZ);
}

export function dsPowerCap() {
  const bevel = 0.015;
  return seatCap(moldedCap(roundedRectShape(powerWidth - 2 * bevel, 0.37, 0.039), powerWidth, 0.40, 0.088, bevel), DS_CONTROLS.powerX, DS_CONTROLS.powerZ);
}

/** Fine shadow and highlight over a shallow engraved letterform. */
export function dsCapLettering(text: string, color: string) {
  const wide = text.length > 1;
  const lightCap = luminance(color) > 0.35;
  const height = wide ? 64 : 128;
  const font = wide ? "500 28px Arial, sans-serif" : "500 68px Arial, sans-serif";
  const engravedFill = new THREE.Color(color).lerp(new THREE.Color(lightCap ? "#575656" : "#979594"), wide ? 0.13 : 0.085).getStyle();
  const textAt = (ctx: CanvasRenderingContext2D, fill: string, offset: number) => {
    ctx.fillStyle = fill;
    ctx.fillText(text, 64, height / 2 + offset, 96);
  };
  const texture = (bump: boolean) => canvasTexture(128, height, (ctx) => {
    ctx.fillStyle = bump ? "#bbb" : color;
    ctx.fillRect(0, 0, 128, height);
    ctx.font = font;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    if (bump) {
      textAt(ctx, "#565656", 0);
    } else {
      textAt(ctx, "rgba(15,14,16,0.38)", wide ? -0.75 : -1);
      textAt(ctx, "rgba(230,228,226,0.28)", wide ? 0.75 : 1);
      textAt(ctx, engravedFill, 0);
    }
  });
  return { map: texture(false), bumpMap: texture(true), bumpScale: wide ? 0.003 : 0.005 };
}

/** Three shallow cut letters in the front rail, made in the same die as the mic slot. */
function micStamp(x: number, z: number, floor: number) {
  const m = [[0, 1], [0, 0], [0.21, 0], [0.50, 0.60], [0.79, 0], [1, 0], [1, 1],
    [0.81, 1], [0.81, 0.29], [0.56, 0.80], [0.44, 0.80], [0.19, 0.29], [0.19, 1]];
  const i = [[0, 0], [0.20, 0], [0.20, 1], [0, 1]];
  const c = new THREE.Shape();
  c.absarc(0.5, 0.5, 0.5, 0.64, 2 * Math.PI - 0.64, false);
  c.absarc(0.5, 0.5, 0.31, -0.64, -2 * Math.PI + 0.64, true);
  c.closePath();
  const letters = [m, i, outline(c).map(p => [p.x, p.y])];
  const offsets = [0, 0.190, 0.258];
  const cuts = letters.map((letter, n) => {
    const loop = letter.map(([u, v]) => new THREE.Vector2(u * 0.155 + offsets[n], (v - 0.5) * 0.15));
    return recess(() => loop.map(p => p.clone()), x, z, [[0, 0], [0, 0.004]], floor);
  });
  // Bound the letter triangulation locally so the short strokes do not form
  // long, thin triangles across the curved rail.
  return recess(rectangle(0.50, 0.21, 0.016), x + 0.206, z, [[0, 0]], 0, cuts);
}

/** Cast-in supports behind the rotating end caps. The concave face clears the barrel. */
export function dsHingeSupport(preview = false) {
  const section = new THREE.Shape();
  const clearance = 0.549;
  section.moveTo(0.05, -0.75);
  section.lineTo(0.05, -clearance);
  section.absarc(0, 0, clearance, -Math.PI / 2, -Math.PI * 1.17, true);
  section.quadraticCurveTo(-0.51, 0.318, -0.56, 0.311);
  section.bezierCurveTo(-0.584, 0.31, -0.596, 0.23, -0.598, 0.10);
  section.lineTo(-0.605, -0.75);
  section.closePath();
  return new THREE.ExtrudeGeometry(section, {
    depth: 0.35, bevelThickness: 0.011, bevelSize: 0.010, bevelSegments: preview ? 1 : 4, curveSegments: preview ? 4 : 24,
  }).translate(0, 0, -0.175).rotateY(-Math.PI / 2);
}

// The flex cable enters the base diagonally beneath the hinge.
function cableSlot(inset: number) {
  const path = new THREE.Shape();
  path.moveTo(0.052 + inset, -0.57 + inset);
  path.lineTo(0.112 - inset, -0.57 + inset);
  path.lineTo(0.132 - inset, -0.344 - 2 * inset);
  path.quadraticCurveTo(0.30, -0.45, 0.397 + inset, -0.579 + inset);
  path.lineTo(1.50 - 4 * inset, -0.584 + inset);
  path.quadraticCurveTo(0.76, -0.38, 0.24, -0.248 - inset);
  path.lineTo(0.318 - inset, -0.187 - inset);
  path.lineTo(0.323 - inset, -0.108 - inset);
  path.lineTo(0.151 + inset, -0.108 - inset);
  path.quadraticCurveTo(0.052 + inset, -0.26, 0.052 + inset, -0.57 + inset);
  return outline(path);
}

export function dsDeckGeometry(thickness: number, preview = false) {
  const { side, powerX, dpadX, dpadZ, dpadSize, actionZ, actionSpacing, actionRadius, smallZ, smallSpacing, powerZ, micX, ledX, ledSpacing, frontZ } = DS_CONTROLS;
  const darkFloor = 1;
  const silverFloor = 2;
  const seam = 3;
  const lip = 4;
  const dpadSeat: Level[] = [[0, 0], [0.014, 0.012, lip], [0.032, 0.020, silverFloor],
    [0.042, 0.031, lip], [0.045, 0.082, seam]];
  const actionSeat: Level[] = [[0, 0], [0.014, 0.004, lip], [0.035, 0.014, silverFloor],
    [0.045, 0.022, lip], [0.051, 0.057, seam]];
  const slot: Level[] = [[0, 0], [0.009, 0.004, lip], [0.015, 0.013], [0.018, frontSlotDrop, seam]];
  const dpad = recess((inset) => outline(dpadShape(dpadSize + 0.10 - 2 * inset, dpadArm + 0.10 - 2 * inset)),
    dpadX, dpadZ, dpadSeat, darkFloor);
  const power = recess(rectangle(powerWidth + 0.65, 0.56, 0.060), powerX, powerZ,
    [[0, 0], [0.010, 0.003], [0.020, 0.012, lip], [0.029, 0.023, silverFloor]], silverFloor,
    [recess(rectangle(powerWidth + 0.068, 0.452, 0.038), powerX, powerZ, [[0, 0], [0.013, 0.035, seam]], darkFloor)]);
  // A narrow dark ledge masks the edge of the full-size digitizer below.
  const touch = recess(rectangle(DS_TOUCH_WIDTH + 0.078, DS_TOUCH_HEIGHT + 0.078, 0.133),
    DS_CONTROLS.screenX, DS_CONTROLS.screenZ,
    [[0, 0], [0.020, 0.012, lip], [0.038, 0.034, seam], [0.052, 0.037, darkFloor],
      [0.054, screenDrop, darkFloor]], darkFloor);
  const actions = [[0, -1], [-1, 0], [1, 0], [0, 1]].map(([dx, dz]) =>
    recess(circle(actionRadius + 0.054), dsActionX(dx), actionZ + dz * actionSpacing, actionSeat, darkFloor));
  const actionWell = recess(inset => {
    const r = actionWellRadius - inset;
    return outline(roundedCrossShape(2 * (actionSpacing + r), 2 * r, r, 0.035 + inset));
  }, side, actionZ, [[0, 0], [actionWellBevel / 2, actionWellDrop / 2], [actionWellBevel, actionWellDrop]], silverFloor, actions);
  const small = [-1, 1].map((direction) =>
    recess((inset) => {
      const points = outline(smallShape(smallWidth + 0.020 - 2 * inset, smallDepth + 0.030 - 2 * inset, direction));
      return THREE.ShapeUtils.isClockWise(points) ? points.reverse() : points;
    }, side + direction * (smallSpacing / 2 + 0.016), smallZ,
    [[0, 0], [0.012, 0.013, lip], [0.020, 0.013, silverFloor], [0.024, 0.049, seam]], darkFloor));

  const uvScale = 0.70;
  const cable = recess(cableSlot, 0, 0, [[0, 0], [0.007, 0.012], [0.009, thickness, seam]]);
  const geometry = profiledSlab({
    w: width, d: depth, t: thickness, preview, rRear: 0.331, rearCornerDepth: 1.40,
    sideRelief: (localZ, x) => {
      const z = localZ + baseCentre;
      const shoulder = 0.068 * ramp(z, -0.37, -0.05) * (1 - ramp(z, 0.09, 0.45));
      const frontTaper = x > 0 ? 0.012 * ramp(z, 5.45, 6.50) : 0;
      return shoulder + frontTaper;
    },
    rFront: DS_FRONT_CORNER, frontCorner: { depth: DS_FRONT_CORNER_DEPTH, topWidth: 0.78 }, uvScale,
    topFaceMaterialIndex: silverFloor, sidewallSegments: 8, straightSegments: 24,
    bevelBottom: 0.023, bottomRoll: [0.021, 0.012, 0.038],
    bevelTop: 0.085, topRoll: [0.073, 0.027, 0.057], wallDraft: [0.014, 0, 0.006], ellipticalRollCorners: true,
    depthProfile: {
      // Sample the shoulders in X and the two panel steps and rolled lip in Z.
      axis: "x",
      sections: [0, 2.8, 3.04, 3.25, 3.5, 3.80, 3.86, 3.91, 3.93, 3.96, 3.985, 4.006, 4.05, 4.11, 4.17, 4.23, 4.5, 5.0, 5.5, 5.63, 6.0, 6.39,
        6.55, 6.72, 6.88, 7.0, 7.12, 7.19, 7.25, 7.32, 7.38].flatMap(x => x ? [-x, x] : [0]).sort((a, b) => a - b),
      crossSections: [-0.58, -0.49, -0.38, -0.28, -0.19, 0.146, 0.18, 0.205, 0.24, 0.256, 0.275, 0.30, 0.36, 0.43,
        5.86, 5.91, 5.95, 5.986, 6.015, 6.04, 6.075, 6.10, 6.12, 6.14, 6.16, 6.18, 6.21, 6.24, ...[0.80, 0.70, 0.60, 0.53, 0.43, 0.33, 0.23, 0.13, 0.08, 0.04, 0.02, 0.01].map(inset => front - inset)].map(z => z - baseCentre),
      height: (y, z, x) => {
        const offset = moldingHeight(x, z + baseCentre);
        // Keep the underside of the silver molding seated on the lower tray.
        const joint = dsDeckJointDrop(x);
        const wall = thickness + offset + joint;
        // Preserve the depth of the controls, then let the full sidewall taper
        // across the uninterrupted rim beyond the last apertures.
        const pocketBand = Math.min(0.16, wall * 0.8)
          * (1 - ramp(Math.abs(x), 7.05, 7.36)) * (1 - ramp(z + baseCentre, front - 0.33, front - 0.09));
        const weight = THREE.MathUtils.clamp((y + thickness / 2) / (thickness - pocketBand), 0, 1);
        return y - joint + weight * (offset + joint);
      },
      preserveNormals: true,
      planarPocketNormals: true,
    },
    topRecesses: [
      power, dpad, ...small, actionWell,
      { ...cable, openFloor: true },
      recess(rectangle(0.132, 0.192, 0.058), 1.45, -0.365,
        [[0, 0], [0.011, 0.009, lip], [0.014, 0.085, seam]], darkFloor),
      recess(rectangle(screenPanelWidth, screenPanelFront - screenPanelRear, 0.12), 0,
        (screenPanelRear + screenPanelFront) / 2, [[0, 0], [0.025, 0.006, lip], [0.065, screenPanelDrop]], silverFloor, [touch]),
      recess(rectangle(0.152, 0.320, 0.055), micX, frontZ, slot, darkFloor),
      micStamp(micX + 0.14, frontZ, seam),
      ...[ledX, ledX + ledSpacing].map((x) => recess(rectangle(0.152, 0.320, 0.055), x, frontZ, slot, darkFloor)),
    ],
    bottomOpenings: [cable.rings[cable.rings.length - 1].outline],
  });
  // Carry the silver grain down the rolled edge. A planar projection alone
  // stretches a single row of texels over a near-vertical wall.
  const { position, uv } = geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const z = position.getZ(i) + baseCentre;
    const down = positive(thickness / 2 + moldingHeight(x, z) - position.getY(i)) * uvScale;
    uv.setXY(i, uv.getX(i) + Math.sign(x) * ramp(Math.abs(x), 7.10, 7.40) * down,
      uv.getY(i) - (ramp(z, 6.99, 7.26) - ramp(-z, 0.37, 0.59)) * down);
  }
  return geometry;
}
