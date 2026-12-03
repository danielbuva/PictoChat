import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { barrelGeometry, canvasTexture, conformToFace, luminance, profiledSlab, roundedCrossShape, roundedRectContour, type FaceHeight, type FaceRecess, type ProfiledSlabOptions } from "../geometry";
import { DSI_DIMENSIONS } from "./dimensions";
import { NO_RAYCAST } from "./parts";

const shoulderWidth = DSI_DIMENSIONS.width * 0.55;
const shoulderDepth = 6.09;
const trimCentre = 0.067;
export const DSI_TOUCH_OFFSET = 0.122;
export const DSI_TOUCH_VERTICAL_BORDER = 0.106;
const shoulderRadius = 0.255;

// Dimensions in cm. The touch window sits slightly forward of the platform centre.
export function dsiTouchSeat(surface: FaceHeight, width: number, z: number) {
  const windowDepth = width * 0.75;
  const positions: number[] = [], normals: number[] = [], indices: number[] = [];
  const geometry = new THREE.BufferGeometry();
  // Give each contour its cross-section normal. The long flat lands between the
  // shoulder, parting groove and glass lip must not inherit a bevel's shading.
  let previous = 0;
  function contour(w: number, d: number, radius: number, height: number, slope: number, forward = 0, material = 0, endSlope = slope) {
    const points = roundedRectContour(w, d, radius);
    const start = positions.length / 3;
    const indexStart = indices.length;
    points.forEach((point, i) => {
      const x = point.x, dz = point.y + forward;
      const nx = x - THREE.MathUtils.clamp(x, radius - w / 2, w / 2 - radius);
      const nz = point.y - THREE.MathUtils.clamp(point.y, radius - d / 2, d / 2 - radius);
      const normal = new THREE.Vector3(nx * slope / radius, 1, nz * endSlope / radius).normalize();
      positions.push(x, surface(x, z + dz) + height, dz);
      normals.push(normal.x, normal.y, normal.z);
      if (start) {
        const j = (i + 1) % points.length;
        indices.push(previous + i, start + i, previous + j, previous + j, start + i, start + j);
      }
    });
    if (start) {
      const count = indices.length - indexStart;
      const group = geometry.groups[geometry.groups.length - 1];
      if (group?.materialIndex === material) group.count += count;
      else geometry.addGroup(indexStart, count, material);
    }
    previous = start;
  }
  // The same molding runs from the wing through the shoulder onto the flat land.
  const rim = 0.061, sideRun = 0.144, endRun = 0.134;
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    const height = rim * t * t * (3 - 2 * t);
    const gradient = 6 * rim * t * (1 - t);
    contour(shoulderWidth - 2 * sideRun * t, shoulderDepth - 2 * endRun * t,
      shoulderRadius - endRun * t, height, gradient / sideRun, trimCentre, 0, gradient / endRun);
  }
  // The hinge-facing land is wider. The insert has a hairline parting groove.
  const insertZ = 0.137;
  contour(7.22, 5.65, 0.105, rim, 0, insertZ, 0);
  contour(7.208, 5.638, 0.099, rim - 0.012, -1, insertZ, 1);
  contour(7.194, 5.624, 0.092, rim - 0.004, 0.65, insertZ, 2);
  contour(7.182, 5.612, 0.086, rim - 0.003, 0, insertZ, 2);
  const frameDepth = windowDepth + 2 * DSI_TOUCH_VERTICAL_BORDER;
  contour(width + 0.222, frameDepth + 0.040, 0.064, rim, 0, DSI_TOUCH_OFFSET, 2);
  contour(width + 0.18, frameDepth - 0.002, 0.044, 0.018, -1, DSI_TOUCH_OFFSET, 1);
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setIndex(indices);
  return { geometry, supportY: 0, screenY: surface(0, z + DSI_TOUCH_OFFSET) + 0.017 };
}

// The barrel's front tangent blends into a short skirt where it meets the deck.
export function dsiHingeFoot(width: number, radius: number, endCap = false) {
  const tangentY = radius * 0.52;
  const tangentZ = Math.sqrt(radius ** 2 - tangentY ** 2);
  const height = radius + tangentY;
  const rear = -0.06, front = radius + 0.105;
  const root = 0.046;
  const exponent = (tangentY / tangentZ) * height / (front - tangentZ);
  const positions: number[] = [], normals: number[] = [], indices: number[] = [];
  for (let i = 0; i <= 20; i++) {
    const t = (i / 20) ** 2;
    // Small concave root fillet, tangent to the deck and to the upright skirt.
    const y = height * t;
    const rootX = Math.sqrt(root ** 2 - Math.max(0, root - y) ** 2);
    const toe = root - rootX;
    const z = front - (front - tangentZ) * t ** exponent + toe;
    const slope = (tangentY / tangentZ) * t ** (exponent - 1) + Math.max(0, root - y) / Math.max(1e-8, rootX);
    const halfDepth = (z - rear) / 2;
    // Round the exposed tip into the cap and keep the joint at the other end fine.
    const tipRadius = endCap ? 0.12 : 0.014;
    const ring = roundedRectContour(2 * halfDepth, width, 0.014, tipRadius);
    for (const [j, point] of ring.entries()) {
      const x = point.y, dz = -point.x, corner = x > 0 ? tipRadius : 0.014;
      positions.push(x, y - 0.0002, dz + (rear + z) / 2);
      const nx = x - THREE.MathUtils.clamp(x, corner - width / 2, width / 2 - corner);
      const nz = dz - THREE.MathUtils.clamp(dz, corner - halfDepth, halfDepth - corner);
      const n = new THREE.Vector3(nx, Math.max(0, nz) * slope, nz).normalize();
      normals.push(n.x, n.y, n.z);
      if (i === 0) continue;
      const a = (i - 1) * ring.length + j, b = (i - 1) * ring.length + (j + 1) % ring.length;
      indices.push(a, a + ring.length, b, b, a + ring.length, b + ring.length);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setIndex(indices);
  return geometry;
}

export const DSI_LED = { firstX: -0.455 * DSI_DIMENSIONS.width, z: 0.030, spacing: 0.30, inset: 0.021, scale: 1.05, widthScale: 1.02 };
const ledRadius = 0.048 * DSI_LED.scale * DSI_LED.widthScale;
const ledHalfLength = 0.15 * DSI_LED.scale;

// The light pipe sits just above a narrow dark flange inside the molded pocket.
export function dsiLedFlange(surface: FaceHeight) {
  const positions: number[] = [], indices: number[] = [];
  for (const [margin, drop] of [[0.014, DSI_LED.inset - 0.005], [-0.003, DSI_LED.inset + 0.003]]) {
    const r = ledRadius + margin, length = 2 * (ledHalfLength + margin);
    const contour = roundedRectContour(2 * r, length, r, r, 10);
    for (const [i, { x, y: z }] of contour.entries()) {
      positions.push(x, surface(x, DSI_LED.z + z) - drop, z);
      if (margin > 0) continue;
      const j = (i + 1) % contour.length;
      indices.push(i, i + contour.length, j, j, i + contour.length, j + contour.length);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}
export const DSI_SKIRT_TRAVEL = 0.022;
export const DSI_SKIRT_ANGLE = Math.PI / 6;

// The outboard end rolls farther along the pin than it does toward the pin.
export function dsiEndKnuckle(radius: number, length: number, rings: THREE.Vector2[] = [], preview = false) {
  const skirtRings = [0.28, 0.31, 0.34].map(x => new THREE.Vector2(radius, x - length / 2));
  const geometry = barrelGeometry(radius, length, 0.086, 0.008, [...skirtRings, ...rings], preview ? 80 : 144, preview ? 8 : 16, 0.080);
  // The circular crown continues into a rounded skirt at the exposed end.
  // Fade it into the cylindrical bearing before reaching the indicator windows.
  const { position, normal } = geometry.attributes;
  const skirtNormals = normal.clone();
  const moved: number[] = [];
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i), z = position.getZ(i);
    const end = 1 - THREE.MathUtils.smoothstep(position.getX(i) + length / 2, 0.10, 0.34);
    if (end === 0 || y >= 0) continue;
    const skirt = Math.hypot(y, z) / (Math.abs(y) ** 3 + Math.abs(z) ** 3) ** (1 / 3);
    const scale = THREE.MathUtils.lerp(1, skirt, end);
    position.setY(i, y * scale);
    position.setZ(i, z * scale);
    moved.push(i);
  }
  geometry.computeVertexNormals();
  for (const i of moved) skirtNormals.setXYZ(i, normal.getX(i), normal.getY(i), normal.getZ(i));
  geometry.setAttribute("normal", skirtNormals);
  return geometry;
}

// Retain the knuckle's rolled ends. Add axial samples around each LED so its
// rounded pocket can be cut into the barrel while leaving the back cylindrical.
export function dsiIndicatorKnuckle(radius: number, length: number, centreX: number, preview = false) {
  const centres = [0, 1, 2].map(i => DSI_LED.firstX - centreX + i * DSI_LED.spacing);
  const rings = centres.flatMap(x => Array.from({ length: 19 }, (_, i) =>
    new THREE.Vector2(radius, x + (i - 9) * 0.009)));
  const geometry = dsiEndKnuckle(radius, length, rings, preview);
  const { position, normal } = geometry.attributes;
  const relief = (x: number, z: number) => {
    const dx = Math.min(...centres.map(cx => Math.abs(x - cx)));
    const tip = Math.max(0, Math.abs(z - DSI_LED.z) - (ledHalfLength - ledRadius));
    const distance = Math.hypot(dx, tip);
    return -(DSI_LED.inset + 0.009) * (1 - THREE.MathUtils.smoothstep(distance, ledRadius + 0.012, ledRadius + 0.028));
  };
  const n = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    const offset = relief(x, z);
    if (y <= 0 || Math.abs(offset) < 1e-6) continue;
    position.setY(i, y + offset);
    const dx = (relief(x + 0.001, z) - relief(x - 0.001, z)) / 0.002;
    const dz = (relief(x, z + 0.001) - relief(x, z - 0.001)) / 0.002;
    n.fromBufferAttribute(normal, i).divideScalar(normal.getY(i));
    n.set(n.x - dx, 1, n.z - dz).normalize();
    normal.setXYZ(i, n.x, n.y, n.z);
  }
  return geometry;
}

export function dsiActionPrint(letter: string, color: string, fontSize = 62, trim = 0) {
  return canvasTexture(128, 128, ctx => {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = luminance(color) > 0.35 ? "#77777a" : "#cfced0";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `400 ${fontSize}px Arial, sans-serif`;
    ctx.fillText(letter, 64, 66);
    if (trim) {
      ctx.lineWidth = trim;
      ctx.strokeStyle = color;
      ctx.strokeText(letter, 64, 66);
    }
  });
}

// Clear the rear lip along the barrel tangent when the lid is at its play
// detent. Only the hinge-facing wall recedes. Both halves meet at the same cut.
export function dsiHingeClearance(geometry: THREE.BufferGeometry, rear: number, centreY: number, splitX: number) {
  const points = geometry.attributes.position;
  const clearanceRadius = DSI_DIMENSIONS.hingeRadius + 0.012;
  for (let i = 0; i < points.count; i++) {
    const z = points.getZ(i);
    const y = points.getY(i) + centreY;
    const cylindricalCut = Math.sqrt(Math.max(0, clearanceRadius ** 2 - y ** 2)) - DSI_DIMENSIONS.hingeRadius * 0.75;
    // At the exposed ends the skirt sweeps back around the cap.
    const end = THREE.MathUtils.smoothstep(Math.abs(points.getX(i)), DSI_DIMENSIONS.width / 2 - 0.12, DSI_DIMENSIONS.width / 2 - 0.03);
    const landCut = 0.080 * THREE.MathUtils.smoothstep(-y, 0.035 + end * 0.12, 0.202 + end * 0.21);
    // The outboard knuckles sweep forward of the circular bearing. Relieve
    // the mating lip around their lower arc, down to the existing skirt land.
    const cap = THREE.MathUtils.smoothstep(Math.abs(points.getX(i)), splitX, splitX + 0.012);
    const skirtY = Math.min(0, y + DSI_SKIRT_TRAVEL * Math.sin(DSI_SKIRT_ANGLE));
    const skirtZ = Math.cbrt(Math.max(0, clearanceRadius ** 3 - Math.abs(skirtY) ** 3))
      + DSI_SKIRT_TRAVEL * Math.cos(DSI_SKIRT_ANGLE);
    const cut = Math.max(0, cylindricalCut, landCut, cap * (skirtZ - DSI_DIMENSIONS.hingeRadius * 0.75));
    const blend = 1 - THREE.MathUtils.smoothstep(z - rear, 0, 0.7);
    // Set the face lip back from the crown. The closed-side edge still follows
    // the bearing, so the clearance opens only on the inside of the hinge.
    const faceSetback = (0.091 - 0.082 * end) * THREE.MathUtils.smoothstep(-y, 0.10, 0.29);
    const lipBlend = 1 - THREE.MathUtils.smoothstep(z - rear, 0.065, 0.45);
    points.setZ(i, z + cut * blend + faceSetback * lipBlend);
  }
  geometry.computeVertexNormals();
  return geometry;
}

// The crown, skirt and deck cutout are offsets of the same molded cross.
function padOutline(size: number, inset: number) {
  return roundedCrossShape(size - 2 * inset, 0.615 - 2 * inset, 0.068 - inset, 0.026 + inset).getPoints().slice(0, -1);
}

export function dsiPadGeometry(size: number) {
  const positions: number[] = [], normals: number[] = [], uv: number[] = [], indices: number[] = [];
  const ring = (inset: number, y: number, angle: number) => {
    const outline = padOutline(size, inset);
    const start = positions.length / 3;
    for (const [i, p] of outline.entries()) {
      const x = p.x, z = p.y;
      const before = p.clone().sub(outline[(i + outline.length - 1) % outline.length]).normalize();
      const after = outline[(i + 1) % outline.length].clone().sub(p).normalize();
      const tangent = before.add(after).normalize();
      const up = Math.sin(angle), out = Math.cos(angle);
      const normal = new THREE.Vector3(tangent.y * out, up, -tangent.x * out).normalize();
      positions.push(x, y, z);
      normals.push(normal.x, normal.y, normal.z);
      uv.push(0.5 + x / size, 0.5 - z / size);
      if (start) {
        const j = (i + 1) % outline.length, previous = start - outline.length;
        indices.push(previous + i, start + i, previous + j, previous + j, start + i, start + j);
      }
    }
    return outline.length;
  };
  const count = ring(0, 0, 0);
  // A narrow chamfer catches light along the straight arms. Ease both edges
  // of the facet into the vertical skirt and the flat printed face.
  const top = 0.18;
  ring(0, top - 0.026, 0);
  ring(0.002, top - 0.021, Math.PI / 4);
  ring(0.020, top - 0.003, Math.PI / 4);
  ring(0.027, top, Math.PI / 2);
  const centre = positions.length / 3;
  positions.push(0, top, 0);
  normals.push(0, 1, 0);
  uv.push(0.5, 0.5);
  for (let i = 0; i < count; i++) indices.push(centre - count + i, centre, centre - count + (i + 1) % count);
  const cap = new THREE.BufferGeometry();
  cap.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  cap.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  cap.setIndex(indices);
  cap.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  return cap;
}

export function dsiDeckGeometry(options: ProfiledSlabOptions) {
  // The final strip of the top roll forms the hairline parting edge of the deck.
  const deck = profiledSlab({ ...options, wallBandMaterial: y => options.t / 2 - y < 0.001 ? 2 : 0 });
  const { position, normal } = deck.attributes;
  // All the pockets open onto one planar molding. Keep their wall normals
  // from interpolating across the long triangles between neighboring holes.
  for (let i = 0; i < position.count; i++) {
    const drop = options.t / 2 - position.getY(i);
    if (Math.abs(drop) < 1e-5) {
      normal.setXYZ(i, 0, 1, 0);
      continue;
    }
    // Follow the elliptical edge section continuously around the two front corners.
    const x = position.getX(i), z = position.getZ(i), reach = options.topRoll![0];
    if (drop > options.bevelTop || z < -options.d / 2 + options.rRear) continue;
    const dx = Math.max(0, Math.abs(x) - (options.w / 2 - options.rFront));
    const dz = Math.max(0, z - (options.d / 2 - options.rFront));
    const radial = Math.hypot(dx, dz);
    if (radial < options.rFront - reach) continue;
    const sin = 1 - drop / options.bevelTop;
    const cos = Math.sqrt(Math.max(0, 1 - sin * sin));
    const n = new THREE.Vector3(Math.sign(x) * dx * cos / radial, sin * reach / options.bevelTop, dz * cos / radial).normalize();
    normal.setXYZ(i, n.x, n.y, n.z);
  }
  return deck;
}

export function dsiRoundPocket(x: number, z: number, radius: number, rimWidth = 0.011): FaceRecess {
  const ring = (clearance: number, drop: number, materialIndex = 0) => ({
    outline: Array.from({ length: 48 }, (_, i) => {
      const angle = i * Math.PI / 24;
      return new THREE.Vector2(x + (radius + clearance) * Math.cos(angle), z + (radius + clearance) * Math.sin(angle));
    }),
    drop, materialIndex,
  });
  return { rings: [ring(rimWidth, 0), ring(0.006, 0.004), ring(0.004, 0.010), ring(0.004, 0.10, 1)], floorMaterial: 1 };
}

// Deck-local pocket with room below the rim for the rocking arm.
export function dsiPadPocket(size: number, x: number, z: number): FaceRecess {
  function outline(clearance: number) {
    return padOutline(size, -clearance).map(p => p.set(p.x + x, p.y + z));
  }
  return {
    rings: [
      { outline: outline(0.010), drop: 0 },
      { outline: outline(0.004), drop: 0.009 },
      { outline: outline(0.004), drop: 0.145, materialIndex: 1 },
    ],
    floorMaterial: 1,
  };
}

export function dsiPadPrint(color: string, xl = false) {
  return canvasTexture(256, 256, ctx => {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 256, 256);
    ctx.translate(128, 128);
    ctx.strokeStyle = luminance(color) > 0.35 ? "#88878a" : "#dad9d6";
    ctx.lineWidth = xl ? 5.5 : 8;
    ctx.lineCap = "round";
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      if (xl) {
        ctx.moveTo(0, -56);
        ctx.lineTo(0, -97);
        ctx.stroke();
      } else {
        ctx.fillStyle = ctx.strokeStyle;
        ctx.roundRect(-4, -99, 8, 46, 1.6);
        ctx.fill();
      }
      ctx.rotate(Math.PI / 2);
    }
  });
}

export function DsiIndicatorSymbols({ position, surface, color, width = 0.9, height = 0.30, symbolScale = 1, xlPlug = false }: {
  position: [number, number, number]; surface: FaceHeight; color: string; width?: number; height?: number; symbolScale?: number; xlPlug?: boolean;
}) {
  const texture = useMemo(() => canvasTexture(264, 78, ctx => {
    ctx.fillStyle = ctx.strokeStyle = color;
    ctx.lineWidth = 6;
    ctx.lineCap = ctx.lineJoin = "round";
    const centerGlyph = (cx: number) => ctx.setTransform(symbolScale, 0, 0, symbolScale, cx * (1 - symbolScale), 39 * (1 - symbolScale));
    centerGlyph(44);
    for (const radius of [13, 26, 39]) {
      ctx.beginPath();
      ctx.arc(44, 57, radius, -Math.PI * 0.72, -Math.PI * 0.28);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(44, 59, 4, 0, 2 * Math.PI);
    ctx.fill();
    centerGlyph(132);
    ctx.beginPath();
    const plug = xlPlug
      ? { top: 31, height: 24, prongOffset: 11, prongTop: 13, stemWidth: 8, stemHeight: 12 }
      : { top: 28, height: 28, prongOffset: 9, prongTop: 16, stemWidth: 6, stemHeight: 15 };
    ctx.roundRect(114, plug.top, 36, plug.height, 9);
    ctx.fill();
    for (const x of [132 - plug.prongOffset, 132 + plug.prongOffset]) {
      ctx.beginPath();
      ctx.moveTo(x, plug.top + 1);
      ctx.lineTo(x, plug.prongTop);
      ctx.stroke();
    }
    ctx.fillRect(132 - plug.stemWidth / 2, 51, plug.stemWidth, plug.stemHeight);
    centerGlyph(220);
    ctx.beginPath();
    ctx.arc(220, 42, 21, -Math.PI * 0.28, Math.PI * 1.28);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(220, 14);
    ctx.lineTo(220, 40);
    ctx.stroke();
  }), [color, symbolScale, xlPlug]);
  const [x, , z] = position;
  const geometry = useMemo(() => conformToFace(
    new THREE.PlaneGeometry(width, height, 6, 2).rotateX(-Math.PI / 2), surface, x, z,
  ), [surface, x, z, width, height]);
  useEffect(() => () => texture.dispose(), [texture]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return <mesh position={position} geometry={geometry} raycast={NO_RAYCAST}>
    <meshBasicMaterial map={texture} transparent depthWrite={false} toneMapped={false} />
  </mesh>;
}

export function dsiPowerPrint(bump = false) {
  return canvasTexture(128, 128, ctx => {
    ctx.fillStyle = bump ? "#aaaaaa" : "#b3b0ac";
    ctx.fillRect(0, 0, 128, 128);
    ctx.lineCap = "round";
    ctx.lineWidth = 9.5;
    ctx.strokeStyle = bump ? "#404040" : "#5f5d5a";
    ctx.beginPath();
    ctx.arc(64, 69, 30, -Math.PI * 0.30, Math.PI * 1.30);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(64, 30);
    ctx.lineTo(64, 65);
    ctx.stroke();
  });
}

// The inside lens and mic face the player along the open-flat barrel centerline.
export const DSI_CAMERA_ANGLE = THREE.MathUtils.degToRad(184.3);
const lensRadius = 0.192;
const socketRadius = 0.278;
const socketDepth = 0.054;
export const DSI_CAMERA = { lens: 0.201, lip: 0.201, rim: 0.239, depth: 0.002, heightScale: 0.97 };
// Set the glass seat below the lowest point of the curved mouth.
export const dsiLensFloor = (radius: number) => Math.sqrt(radius ** 2 - (DSI_CAMERA.rim * DSI_CAMERA.heightScale) ** 2) - DSI_CAMERA.depth;
export const DSI_MIC_X = 0.074 * DSI_DIMENSIONS.width;
const micDepth = 0.031;
export const dsiMicFloor = (radius: number) => radius - micDepth + 0.001;

export function dsiMicStamp() {
  return canvasTexture(256, 128, ctx => {
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, 256, 128);
    ctx.fillStyle = "#555";
    ctx.font = "600 92px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("MIC.", 128, 65);
  });
}

// Work in camera coordinates, with the countersinks opening toward +Y.
export function cutBarrelSocket(barrel: THREE.BufferGeometry, centreX: number, inner: number, outer: number, depth: number, flatFloor?: number, heightScale = 1, mouthChamfer = 0, forwardDraft = 0) {
  const { position, normal } = barrel.attributes;
  const n = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i) - centreX, y = position.getY(i), z = position.getZ(i);
    const distance = Math.hypot(x, z / heightScale);
    // Widen just the forward wall of the countersink while the bore stays concentric.
    const span = outer - inner + forwardDraft * z;
    if (y <= 0 || distance >= inner + span) continue;
    const t = THREE.MathUtils.clamp((distance - inner) / span, 0, 1);
    const floor = flatFloor ?? y - depth;
    let blend = t * t * (3 - 2 * t), gradient = 6 * t * (1 - t);
    if (mouthChamfer > 0) {
      // The steep bore breaks into a shallower conical band at the mouth.
      const shoulder = 1 - mouthChamfer / (outer - inner);
      gradient = t <= shoulder ? 0.86 / shoulder : 0.14 / (1 - shoulder);
      blend = t <= shoulder ? t * gradient : 0.86 + (t - shoulder) * gradient;
      if (distance <= inner) gradient = 0;
    }
    const slope = (y - floor) * gradient / span;
    position.setY(i, THREE.MathUtils.lerp(floor, y, blend));
    const radial = distance > 0 ? slope / distance : 0;
    n.set(-radial * x, 1, (flatFloor === undefined ? 1 : blend) * z / y - radial * z / heightScale ** 2 + slope * t * forwardDraft).normalize();
    normal.setXYZ(i, n.x, n.y, n.z);
  }
}

export function cameraSamples(radius: number) {
  return Array.from({ length: 39 }, (_, i) => new THREE.Vector2(radius, (i - 19) * 0.015));
}

export function dsiCameraBarrel(radius: number, length: number, angle = Math.PI - 0.075, rim = socketRadius, endBevel = 0.016, depth = socketDepth, lens = lensRadius) {
  const barrel = barrelGeometry(radius, length, endBevel, endBevel, cameraSamples(radius), 160).rotateX(-angle);
  cutBarrelSocket(barrel, 0, lens, rim, depth);
  return barrel.rotateX(angle);
}

export function dsiInnerBarrel(radius: number, length: number, preview = false) {
  const samples = Array.from({ length: 87 }, (_, i) => new THREE.Vector2(radius, (i - 43) * 0.0075));
  for (let i = -12; i <= 12; i++) samples.push(new THREE.Vector2(radius, DSI_MIC_X + i * 0.007));
  const barrel = barrelGeometry(radius, length, 0.006, 0.006, samples, preview ? 144 : 384).rotateX(-DSI_CAMERA_ANGLE);
  cutBarrelSocket(barrel, 0, DSI_CAMERA.lip, DSI_CAMERA.rim, DSI_CAMERA.depth, dsiLensFloor(radius), DSI_CAMERA.heightScale);
  cutBarrelSocket(barrel, DSI_MIC_X, 0.059, 0.082, micDepth, undefined, 1, 0.010);
  // Unwrap the MIC stamp in arc length so its relief follows the roll.
  const { uv, position } = barrel.attributes;
  for (let i = 0; i < uv.count; i++) {
    const arc = radius * ((0.5 - 2 * uv.getX(i)) * Math.PI + DSI_CAMERA_ANGLE - Math.PI);
    uv.setXY(i, (position.getX(i) - DSI_MIC_X - 0.317) / 0.507 + 0.5, arc / 0.24 + 0.5);
  }
  return barrel.rotateX(DSI_CAMERA_ANGLE);
}

// Shallow shoulders on the pin form the floor of each circumferential joint.
export function dsiHingePin(radius: number, barrelLength: number, jointWidth: number) {
  const bearing = radius - 0.033, shaft = radius * 0.61;
  const end = barrelLength / 2, outer = end + jointWidth + 0.016, inner = end - 0.016;
  const profile = [[0, -outer], [bearing, -outer], [bearing, -inner], [shaft, -inner],
    [shaft, inner], [bearing, inner], [bearing, outer], [0, outer]];
  return new THREE.LatheGeometry(profile.map(([r, x]) => new THREE.Vector2(r, x)), 96).rotateZ(-Math.PI / 2);
}

export function DsiHingeCamera({ radius, material, compact = false, xl = false, subduedIris = false, depth = socketDepth, glassRadius = lensRadius, flatFloor }: { radius: number; material: THREE.Material; compact?: boolean; xl?: boolean; subduedIris?: boolean; depth?: number; glassRadius?: number; flatFloor?: number }) {
  const socket = useMemo(() => {
    const positions: number[] = [], indices: number[] = [];
    if (!xl) return null;
    const sections = [[0.239, 0], [0.228, 0.007], [0.211, 0.01], [0.198, 0.003]];
    for (const [i, [size, lift]] of sections.entries()) {
      for (let j = 0; j < 48; j++) {
        const angle = j * Math.PI / 24, dz = size * Math.sin(angle);
        positions.push(size * Math.cos(angle), Math.sqrt(radius * radius - dz * dz) + lift, dz);
        if (i) {
          const a = (i - 1) * 48 + j, b = (i - 1) * 48 + (j + 1) % 48;
          indices.push(a, a + 48, b, b, a + 48, b + 48);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }, [radius, compact, xl]);
  const glass = useMemo(() => canvasTexture(128, 128, ctx => {
    ctx.fillStyle = "#0e0e12";
    ctx.fillRect(0, 0, 128, 128);
    const iris = ctx.createRadialGradient(50, 46, 0, 64, 64, 46);
    iris.addColorStop(0, subduedIris ? "#333b3c" : "#303837");
    iris.addColorStop(0.5, subduedIris ? "#28292e" : "#252326");
    if (subduedIris) {
      iris.addColorStop(0.68, "#202126");
    }
    iris.addColorStop(0.84, "#1a1920");
    iris.addColorStop(1, "#101013");
    ctx.fillStyle = iris;
    ctx.fillRect(0, 0, 128, 128);
    ctx.beginPath();
    ctx.arc(64, 64, subduedIris ? 12 : 15, 0, 2 * Math.PI);
    ctx.fillStyle = subduedIris ? "#1b1b1f" : "#131118";
    ctx.fill();
  }), [subduedIris]);
  const lens = useMemo(() => {
    const disc = new THREE.RingGeometry(0, xl ? 0.20 : glassRadius, 48, 6).rotateX(-Math.PI / 2);
    if (flatFloor !== undefined) return disc.translate(0, flatFloor + 0.004, 0);
    return conformToFace(disc, (_x, dz) => Math.sqrt(radius * radius - dz * dz) + (xl ? 0.005 : 0.004 - depth));
  }, [radius, xl, flatFloor, depth, glassRadius]);
  useEffect(() => () => { socket?.dispose(); lens.dispose(); }, [socket, lens]);
  useEffect(() => () => glass.dispose(), [glass]);
  return <>
    {socket && <mesh geometry={socket} material={material} raycast={NO_RAYCAST} />}
    <mesh geometry={lens} raycast={NO_RAYCAST}><meshBasicMaterial map={glass} toneMapped={false} /></mesh>
  </>;
}
