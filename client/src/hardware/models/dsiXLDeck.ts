import * as THREE from "three";
import { cutBarrelSocket } from "./dsiDeck";
import { XL_HINGE_SEAM_X } from "./dsiXLLid";
import { barrelGeometry, canvasTexture, luminance, profiledSlab, roundedCrossShape, roundedRectContour, type FaceHeight, type FaceRecess, type ProfiledSlabOptions } from "../geometry";

// Inactive glass between the active LCD and the fine molded gasket (centimetres).
export const XL_DIGITIZER_MARGIN = { x: 0.13, z: 0.12 };
const gasket = 0.020;

// The glass lies 0.12 mm above this mounting plane in ScreenAssembly.
export const XL_TOUCH_Y = 0.014;

/** Mold the deck, digitizer shoulder and bezel rebate as one continuous shell. */
export function xlDeckGeometry(options: ProfiledSlabOptions, surface: FaceHeight, deckZ: number, width: number, screenZ: number) {
  const glassWidth = width + 2 * XL_DIGITIZER_MARGIN.x;
  const glassDepth = width * 0.75 + 2 * XL_DIGITIZER_MARGIN.z;
  const frameWidth = 9.29, frameDepth = 7.17, corner = 0.26;
  const center = screenZ - deckZ;
  const shoulderWidth = 0.36;
  const land = 0.057;
  const rings: FaceRecess["rings"] = [];
  function ring(w: number, d: number, radius: number, y: number, materialIndex = 0) {
    const outline = roundedRectContour(w, d, radius, radius, 24);
    for (const point of outline) point.y += center;
    rings.push({ outline, drop: land - y, materialIndex });
  }
  // Sample parallel contours so the height profile rolls evenly around the corners.
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    const outset = shoulderWidth * (1 - t);
    ring(frameWidth + 2 * outset, frameDepth + 2 * outset, corner + outset, land);
  }
  // A narrow tooling joint separates the raised bezel from the molded shoulder.
  ring(frameWidth - 0.012, frameDepth - 0.012, corner - 0.006, land - 0.005, 2);
  ring(frameWidth - 0.026, frameDepth - 0.026, corner - 0.013, land);
  ring(frameWidth - 0.11, frameDepth - 0.11, corner - 0.05, land + 0.002);
  ring(glassWidth + 0.13, glassDepth + 0.13, 0.126, land + 0.007);
  ring(glassWidth + 0.05, glassDepth + 0.05, 0.090, land + 0.013);
  ring(glassWidth + 2 * gasket, glassDepth + 2 * gasket, 0.084, XL_TOUCH_Y + 0.021);
  ring(glassWidth, glassDepth, 0.064, XL_TOUCH_Y + 0.010, 3);
  ring(glassWidth - 0.030, glassDepth - 0.030, 0.050, XL_TOUCH_Y + 0.001, 2);

  // Keep the surrounding deck on its shallow dish, easing to a level glass seat.
  return profiledSlab({ ...options, topRecesses: [{ rings, openFloor: true }, ...(options.topRecesses ?? [])],
    depthProfile: {
      sections: [-3, -1.5, 0, 1.5, 3], crossSections: [-6.4, 0, 6.4],
      preserveNormals: true, planarPocketNormals: true,
      height: (y, z, x) => {
        const dx = Math.abs(x) - frameWidth / 2 + corner;
        const dz = Math.abs(z - center) - frameDepth / 2 + corner;
        const distance = Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) - corner;
        const shoulder = 1 - THREE.MathUtils.smoothstep(distance, 0, shoulderWidth);
        const relief = THREE.MathUtils.lerp(surface(x, z + deckZ), land, shoulder);
        return y + relief * THREE.MathUtils.smoothstep(y, 0, options.t / 2 - 0.02);
      },
    },
  });
}

export const XL_SMALL_RADIUS = 0.222;

function xlPadOutline(span: number, inset: number) {
  return roundedCrossShape(span - 2 * inset, 0.64 - 2 * inset,
    0.056 - inset, 0.040 + inset).getPoints().slice(0, -1);
}

export function xlPadPocket(span: number, x: number, z: number): FaceRecess {
  const ring = (clearance: number, drop: number) => ({
    outline: xlPadOutline(span, -clearance).map(p => p.set(p.x + x, p.y + z)), drop,
  });
  return { rings: [ring(0.018, 0), ring(0.012, 0.005), ring(0.011, 0.14)], floorMaterial: 3 };
}

export function xlPadCap(span: number) {
  const bevel = 0.036;
  const height = 0.18;
  const positions: number[] = [], normals: number[] = [], uvs: number[] = [], indices: number[] = [];
  const ring = (outline: THREE.Vector2[], y: number, angle: number) => {
    const start = positions.length / 3;
    const count = outline.length;
    for (const [i, point] of outline.entries()) {
      const { x, y: z } = point;
      // Use the profile tangent so the long arm edges shade evenly up to their corners.
      const before = outline[(i + count - 1) % count], after = outline[(i + 1) % count];
      const tangent = point.clone().sub(before).normalize().add(after.clone().sub(point).normalize()).normalize();
      normals.push(tangent.y * Math.cos(angle), Math.sin(angle), -tangent.x * Math.cos(angle));
      positions.push(x, y, z);
      uvs.push(0.5 + x / span, 0.5 - z / span);
      if (start) {
        const next = (i + 1) % count, prev = start - count;
        indices.push(prev + i, start + i, prev + next, prev + next, start + i, start + next);
      }
    }
  };
  const skirt = xlPadOutline(span, 0);
  ring(skirt, 0, 0);
  for (let i = 0; i <= 8; i++) {
    const angle = i * Math.PI / 16;
    ring(xlPadOutline(span, bevel * (1 - Math.cos(angle))), height - bevel + bevel * Math.sin(angle), angle);
  }
  const faceCount = skirt.length;
  const centre = positions.length / 3;
  positions.push(0, height, 0);
  normals.push(0, 1, 0);
  uvs.push(0.5, 0.5);
  for (let i = 0; i < faceCount; i++) {
    indices.push(centre - faceCount + i, centre, centre - faceCount + (i + 1) % faceCount);
  }
  const cap = new THREE.BufferGeometry();
  cap.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  cap.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  cap.setIndex(indices);
  cap.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  return cap;
}

export const XL_POWER_RADIUS = 0.310;

export function xlPowerPocket(x: number, z: number): FaceRecess {
  // A shallow dished land around the cap rolls down into its clearance gap.
  const profile = [[0.052, 0], [0.044, -0.002], [0.033, -0.013],
    [0.023, -0.016], [0.012, -0.016], [0.005, -0.021], [-0.006, -0.080]];
  return { rings: profile.map(([offset, y]) => ({
    outline: Array.from({ length: 64 }, (_, i) => {
      const a = 2 * Math.PI * i / 64;
      return new THREE.Vector2(x + (XL_POWER_RADIUS + offset) * Math.cos(a),
        z + (XL_POWER_RADIUS + offset) * Math.sin(a));
    }),
    drop: -y,
  })) };
}

// The axle fills the knuckle joints, with a waist behind the recessed camera.
export function xlHingePin(radius: number, length: number) {
  const waist = [-0.42, -0.28, 0.28, 0.42].map(x =>
    new THREE.Vector2(radius - (Math.abs(x) < 0.3 ? 0.08 : 0), x));
  return barrelGeometry(radius, length, 0, 0, waist, 80);
}

export const XL_CAMERA_ANGLE = Math.PI - 0.015;
export const XL_CAMERA_DEPTH = 0.014;
const cameraSeatRadius = 0.204;
const cameraMouthRadius = 0.229;
export const XL_CAMERA_LENS = 0.122;
export const xlCameraFloor = (radius: number) => Math.sqrt(radius ** 2 - cameraSeatRadius ** 2) - XL_CAMERA_DEPTH;

export function xlCameraSeat(radius: number) {
  // The flat optical seat opens onto a narrow chamfer following the curved skin.
  const sections = [[0, 0], [cameraSeatRadius, 0], [cameraSeatRadius + 0.004, 0.60], [cameraMouthRadius - 0.004, 0.88], [cameraMouthRadius, 1]];
  const segments = 80;
  const seat = new THREE.RingGeometry(0, 1, segments, sections.length - 1).rotateX(-Math.PI / 2);
  const pos = seat.attributes.position;
  const floor = xlCameraFloor(radius);
  sections.forEach(([r, rise], row) => {
    for (let i = 0; i <= segments; i++) {
      const angle = 2 * Math.PI * i / segments;
      const z = -r * Math.sin(angle);
      const crown = Math.sqrt(radius ** 2 - z ** 2);
      pos.setXYZ(row * (segments + 1) + i, r * Math.cos(angle), THREE.MathUtils.lerp(floor, crown, rise) + 0.002, z);
    }
  });
  seat.addGroup(0, segments * 6, 0);
  seat.addGroup(segments * 6, segments * 6 * (sections.length - 2), 1);
  seat.computeVertexNormals();
  return seat;
}

const collarLength = 0.69;
const XL_HINGE_END_ROUND = 0.225;
const lowerEndRadius = 0.10;
// Bow the cap joint toward the end at the crown of the barrel.
const seamBow = (y: number, radius: number) => 0.011 * (y / radius) ** 2;
export const XL_LED = { z: -0.034, scale: 1.27, widthScale: 1.18 / 1.27, inset: 0.007 };
const endRelief = (z: number, radius: number) => 0.062 * THREE.MathUtils.smoothstep(-z / radius, 0.55, 1);

/** Stationary molding under the axle. The low saddle at either end closes the
 * gap beneath the rounded cap; the long front wall meets the barrel tangentially. */
export function xlHingeSaddle(length: number, radius: number, surface: FaceHeight, axleZ: number) {
  const half = length / 2 - 0.014;
  const section = new THREE.Shape();
  section.moveTo(-radius + 0.016, -0.015);
  section.lineTo(-radius + 0.016, 0.18);
  section.quadraticCurveTo(-radius + 0.016, 0.23, -radius + 0.070, 0.23);
  section.lineTo(0.22, radius + 0.14);
  // Tuck the foot beneath the barrel tangent where the hinge meets the deck.
  section.lineTo(radius * 0.78, radius + 0.16);
  const landing = radius + 0.078;
  section.bezierCurveTo(radius, radius - 0.07, landing - 0.025, 0.065, landing - 0.016, 0.022);
  section.quadraticCurveTo(landing - 0.008, 0.004, landing, -0.002);
  section.lineTo(landing, -0.015);
  section.closePath();
  const outline = section.getPoints(16);
  outline.pop(); // closed contour shares its first and last point
  const positions: number[] = [], indices: number[] = [];
  // Sample the 1 mm plan fillet densely at its outboard tangent.
  const endBands = [...Array.from({ length: 9 }, (_, i) => lowerEndRadius * (1 - Math.cos(i * Math.PI / 16))),
    0.13, 0.19, 0.26, 0.36];
  const stations = [...endBands.map(d => d - half), -XL_HINGE_SEAM_X, -XL_HINGE_SEAM_X + 0.08,
    0, XL_HINGE_SEAM_X - 0.08, XL_HINGE_SEAM_X, ...endBands.map(d => half - d).reverse()];
  const count = outline.length;
  for (const [i, x] of stations.entries()) {
    const tipDistance = half - Math.abs(x);
    const end = 1 - THREE.MathUtils.smoothstep(tipDistance, 0, 0.36);
    const run = Math.max(0, lowerEndRadius - tipDistance);
    const inset = lowerEndRadius - Math.sqrt(Math.max(0, lowerEndRadius ** 2 - run ** 2));
    for (const [j, point] of outline.entries()) {
      const z = point.x * (1 - (point.x < 0 ? 0.04 : 0.17) * end)
        - inset * THREE.MathUtils.smoothstep(point.x, 0, radius)
        + endRelief(point.x, radius) * THREE.MathUtils.smoothstep(Math.abs(x), XL_HINGE_SEAM_X - 0.08, XL_HINGE_SEAM_X);
      // The stationary end wall meets the circular cap on a horizontal chord.
      const chord = radius * 0.50;
      const endBevel = Math.max(0, 1 - Math.abs(point.y - chord) / 0.065);
      const endHeight = Math.min(point.y, chord) - 0.065 * endBevel ** 2 / 4;
      const h = THREE.MathUtils.lerp(point.y, endHeight, end);
      positions.push(x, surface(x, z + axleZ) + h, z);
      if (!i) continue;
      const a = (i - 1) * count + j, b = (i - 1) * count + (j + 1) % count;
      indices.push(a, b, a + count, b, b + count, a + count);
    }
  }
  // Separate the end-face normals from the rolled strip around them.
  for (const side of [0, stations.length - 1]) {
    const start = positions.length / 3;
    const sectionPoints = outline.map((_, j) => {
      const at = (side * count + j) * 3;
      const [x, y, z] = positions.slice(at, at + 3);
      positions.push(x, y, z);
      return new THREE.Vector2(z, y);
    });
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(sectionPoints, [])) {
      indices.push(start + a, start + (side ? c : b), start + (side ? b : c));
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

// The inner skin runs uninterrupted between the end caps. Two tooling
// lines on the exterior arc end before wrapping onto the camera face.
export function xlHingeBarrel(radius: number, length: number, micX: number, preview = false) {
  const half = length / 2;
  const joint = half - collarLength;
  // Resolve the narrow countersink both along and around the barrel.
  const samples = Array.from({ length: 73 }, (_, i) => new THREE.Vector2(radius, (i - 36) * 0.0075));
  for (let i = -12; i <= 12; i++) samples.push(new THREE.Vector2(radius, micX + i * 0.008));
  for (const side of [-1, 1]) {
    for (let i = 1; i < 10; i++) samples.push(new THREE.Vector2(radius, side * (joint + collarLength * i / 10)));
    for (const dx of [-0.022, -0.008, 0, 0.008, 0.022]) samples.push(new THREE.Vector2(radius, side * (joint + dx)));
  }
  samples.sort((a, b) => a.y - b.y);
  const barrel = barrelGeometry(radius, length, 0.005, 0.005, samples, preview ? 128 : 320).rotateX(-XL_CAMERA_ANGLE);
  // Clear the triangulated barrel beneath the seat's circular chamfer.
  cutBarrelSocket(barrel, 0, cameraMouthRadius, cameraMouthRadius + 0.012, XL_CAMERA_DEPTH, xlCameraFloor(radius));
  cutBarrelSocket(barrel, micX, 0.074, 0.092, 0.019);
  barrel.rotateX(XL_CAMERA_ANGLE);

  const { position, uv, normal } = barrel.attributes;
  const colors = new THREE.Float32BufferAttribute(new Float32Array(position.count * 3), 3);
  const n = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    // The barrel and cap edges follow the same arc when the lid lies flat.
    const edge = THREE.MathUtils.smoothstep(Math.abs(x), joint, half);
    position.setX(i, x + Math.sign(x) * edge * seamBow(y, radius));
    const arc = radius * ((0.5 - 2 * uv.getX(i)) * Math.PI + XL_CAMERA_ANGLE - Math.PI);
    uv.setXY(i, (x - micX - 0.485) / 0.765 + 0.5, arc / 0.25 + 0.5);
    // A narrow recessed parting line wraps the two exposed collars.
    const groove = (1 - THREE.MathUtils.smoothstep(Math.abs(Math.abs(x) - joint), 0.008, 0.022))
      * THREE.MathUtils.smoothstep(y / radius, -0.48, -0.08);
    const shade = 1 - 0.46 * groove;
    colors.setXYZ(i, shade, shade, shade);
    const radialScale = 1 - 0.006 * groove / radius;
    position.setY(i, y * radialScale);
    position.setZ(i, z * radialScale);
    if (y <= 0) continue;

    // Ease the crown down from the knuckles to the flatter lid silhouette.
    const t = THREE.MathUtils.clamp((half - Math.abs(x)) / collarLength, 0, 1);
    const drop = 0.060 * t * t * (3 - 2 * t);
    const slope = -Math.sign(x) * 0.060 * 6 * t * (1 - t) / collarLength;
    const h = y / radius;
    position.setY(i, y * radialScale - drop * h * h);
    n.fromBufferAttribute(normal, i);
    n.y /= 1 - 2 * drop * h / radius;
    n.x += n.y * slope * h * h;
    n.normalize();
    normal.setXYZ(i, n.x, n.y, n.z);
  }
  barrel.setAttribute("color", colors);
  return barrel;
}

export function xlHingeEnd(radius: number, length: number, windowCentres: number[] = [], preview = false) {
  const windowRadius = 0.048 * XL_LED.scale * XL_LED.widthScale;
  const straightHalf = 0.15 * XL_LED.scale - windowRadius;
  const samples = Array.from({ length: 9 }, (_, i) => (i - 4) * length / 10);
  for (const x of windowCentres) {
    for (let i = -16; i <= 16; i++) samples.push(x + i * 0.006);
  }
  const tipRound = 0.265;
  const rings = samples.filter(x => x > -length / 2 + tipRound).sort((a, b) => a - b).map(x => new THREE.Vector2(radius, x));
  const radial = windowCentres.length ? (preview ? 144 : 320) : (preview ? 48 : 80);
  const part = barrelGeometry(radius, length, tipRound, 0.006, rings, radial, preview ? 8 : 12, XL_HINGE_END_ROUND);
  const pos = part.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    // The broad crown turns into a circular 1 mm fillet on the exposed
    // lower arc. Keep the flat end disk and the inboard joint at their stations.
    const fromTip = pos.getX(i) + length / 2;
    if (fromTip <= tipRound + 1e-6) {
      const radial = Math.hypot(pos.getY(i), pos.getZ(i));
      const lowerArc = THREE.MathUtils.smoothstep(-pos.getY(i) / radial, -0.15, 0.70);
      const tangent = radius - XL_HINGE_END_ROUND;
      const rounded = radial < tangent
        ? radial * (radius - lowerEndRadius) / tangent
        : radius - (radius - radial) * lowerEndRadius / XL_HINGE_END_ROUND;
      const scale = THREE.MathUtils.lerp(1, rounded / radial, lowerArc);
      pos.setXYZ(i, -length / 2 + fromTip * THREE.MathUtils.lerp(1, lowerEndRadius / tipRound, lowerArc),
        pos.getY(i) * scale, pos.getZ(i) * scale);
    }
    const x = pos.getX(i), z = pos.getZ(i);
    // The inboard mouth bows outward across the crown. Its outer tip stays fixed.
    const mouth = THREE.MathUtils.smoothstep(x, 0, length / 2 - 0.009);
    pos.setX(i, x - mouth * seamBow(pos.getY(i), radius));
    // Sweep the underside of the endcap into its stationary foot.
    const lower = THREE.MathUtils.smoothstep(-pos.getY(i) / radius, 0, 0.85);
    const end = 1 - THREE.MathUtils.smoothstep(x, -length / 2 + XL_HINGE_END_ROUND, length / 2 - 0.009);
    // Broaden the lower arc only near the stationary end wall. Its rounded
    // foot then meets the saddle without a waist below the circular crown.
    const y = pos.getY(i);
    if (y < 0 && end > 0) {
      const radial = Math.hypot(y, z);
      const squareScale = ((y / radial) ** 8 + (z / radial) ** 8) ** (-1 / 8);
      const scale = THREE.MathUtils.lerp(1, squareScale, end);
      pos.setY(i, y * scale);
      pos.setZ(i, z * scale);
    }
    // Relieve only the lid-facing tangent; retain the round crown and the deck-side edge.
    const rearClearance = endRelief(z, radius) * THREE.MathUtils.lerp(0.30, 1, lower) * end;
    // A short chord at the deck tangent forms the cap's lower landing.
    pos.setZ(i, Math.min(pos.getZ(i) + rearClearance, radius - 0.012 * end));
    if (pos.getY(i) > 0) {
      // The inserts follow the barrel crown just below its surface.
      const tip = Math.max(0, Math.abs(z - XL_LED.z) - straightHalf);
      for (const cx of windowCentres) {
        const distance = Math.hypot(x - cx, tip) - windowRadius;
        const drop = (XL_LED.inset + 0.008) * (1 - THREE.MathUtils.smoothstep(distance, 0.002, 0.020));
        pos.setY(i, pos.getY(i) - drop);
      }
    }
  }
  part.computeVertexNormals();
  for (let i = 0; i < pos.count; i++) {
    if (pos.getX(i) < -length / 2 + 1e-6) part.attributes.normal.setXYZ(i, -1, 0, 0);
  }
  return part;
}

export function xlMicStamp() {
  return canvasTexture(256, 128, ctx => {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, 256, 128);
    ctx.fillStyle = "#cecece";
    ctx.font = "92px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("MIC.", 128, 67, 220);
  });
}

export function xlPowerPrint(color: string) {
  return canvasTexture(128, 128, ctx => {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 128, 128);
    ctx.translate(64, 64);
    ctx.scale(0.90, 0.90);
    ctx.translate(-64, -64);
    ctx.strokeStyle = luminance(color) > 0.35 ? "#68666a" : "#d1cfd2";
    ctx.lineWidth = 10;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(64, 69, 35, -Math.PI * 0.30, Math.PI * 1.30);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(64, 24);
    ctx.lineTo(64, 64);
    ctx.stroke();
  });
}

/** Combined accessory slot and headphone jack in the XL's front wall (local XY). */
export function xlAudioOpening(x: number, y: number) {
  const shape = new THREE.Shape();
  const jackX = x + 0.37, radius = 0.178;
  const joinAngle = Math.PI * 0.75;
  const joinX = jackX + radius * Math.cos(joinAngle);
  const halfHeight = radius * Math.sin(joinAngle);
  const left = x - 0.55, corner = 0.045;
  shape.moveTo(joinX, y + halfHeight);
  shape.lineTo(left + corner, y + halfHeight);
  shape.quadraticCurveTo(left, y + halfHeight, left, y + halfHeight - corner);
  shape.lineTo(left, y - halfHeight + corner);
  shape.quadraticCurveTo(left, y - halfHeight, left + corner, y - halfHeight);
  shape.lineTo(joinX, y - halfHeight);
  shape.absarc(jackX, y, radius, -joinAngle, joinAngle, false);
  shape.closePath();
  return shape;
}
