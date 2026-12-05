import * as THREE from "three";
import { profiledSlab, type FaceHeight, type FaceRecess } from "../geometry";
import { DSI_DIMENSIONS } from "./dimensions";
import { DSI_SKIRT_ANGLE, DSI_SKIRT_TRAVEL } from "./dsiDeck";
import { DSI_KNUCKLE_LENGTH, DSI_LID_CORNERS } from "./dsiInnerLid";

const { width, depth, hingeRadius: radius, lidThickness } = DSI_DIMENSIONS;
const collarStart = width * 0.325;
const collarInnerEdge = collarStart + 0.020;
const collarEnd = width / 2 - DSI_KNUCKLE_LENGTH - 0.010;
const barrelFront = radius + 0.103;
const rimRoll = 0.145;
const front = depth - radius;
const rear = -radius * 0.95;
const centre = (front + rear) / 2;

// The inner edge of each collar follows the swept cutout in the lid.
const collarSlope = 0.048 / (barrelFront - rear);
function collarSweep(z: number) {
  return collarSlope * THREE.MathUtils.clamp(z - rear, 0, barrelFront - rear);
}
// Ease the joint outboard at the barrel tangents. The relief stays within
// the 0.014 axial clearance even when the rotating and fixed lips cross.
const jointRelief = 0.012;
function jointOffset(z: number) {
  return collarSweep(0) + jointRelief * Math.min(1, (z / radius) ** 2);
}

// The bearing and pin under the collars share their seam, including the arc
// behind the crown where the bearing is visible through the clearance.
export function dsiSweepBarrelEnds(geometry: THREE.BufferGeometry, centreX = 0) {
  const { position, normal } = geometry.attributes;
  const n = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), z = position.getZ(i);
    const lidX = x + centreX;
    if (Math.abs(lidX) < collarStart) continue;
    const side = Math.sign(lidX);
    const blend = THREE.MathUtils.clamp((Math.abs(lidX) - collarInnerEdge) / (collarEnd - collarInnerEdge), 0, 1);
    const offset = jointOffset(z);
    position.setX(i, x + side * THREE.MathUtils.lerp(collarSweep(z), offset, blend));
    n.fromBufferAttribute(normal, i);
    if (blend > 0 && blend < 1) n.x /= 1 + (offset - collarSweep(z)) / (collarEnd - collarInnerEdge);
    if (z > rear && z < barrelFront) n.z -= side * n.x * collarSlope * (1 - blend);
    if (Math.abs(z) < radius) n.z -= side * n.x * blend * 2 * jointRelief * z / radius ** 2;
    n.normalize();
    normal.setXYZ(i, n.x, n.y, n.z);
  }
  return geometry;
}

// The upper molding follows the rear barrel arc, then leaves its crown on a
// horizontal tangent. The end cutouts clear the knuckles as the lid opens.
export function dsiOuterLid(thickness: number, lidCentre: number, surface: FaceHeight) {
  const cameraX = width * (0.865 - 0.5);
  const cameraZ = depth * 0.773 - radius;
  const glass = 1, optic = 2, lamp = 3, seam = 4;
  function window(x: number, sections: [number, number, number?][], floorMaterial: number): FaceRecess {
    return {
      rings: sections.map(([r, drop, materialIndex]) => ({
        outline: Array.from({ length: 64 }, (_, i) => {
          const angle = i * Math.PI / 32;
          return new THREE.Vector2(x + r * Math.cos(angle), cameraZ - centre + r * Math.sin(angle));
        }),
        drop, materialIndex,
      })),
      floorMaterial,
    };
  }
  const cameraRadius = width * 0.041;
  const glassDrop = 0.006;
  const camera = window(cameraX, [
    [cameraRadius, 0], [cameraRadius - 0.004, 0.001], [cameraRadius - 0.008, 0.004],
    [cameraRadius - 0.010, 0.008, seam], [cameraRadius - 0.014, 0.009, glass],
    [cameraRadius - 0.018, 0.007, glass], [cameraRadius - 0.022, glassDrop, glass],
  ], glass);
  camera.recesses = [window(cameraX,
    [[0.137, 0], [0.131, 0.009, seam], [0.122, 0.006, optic], [0.086, 0.003, optic]], optic)];
  const indicatorRadius = width * 0.00645;
  const indicator = window(cameraX + width * 0.074,
    [[indicatorRadius, 0], [indicatorRadius - 0.006, 0.006, seam], [indicatorRadius - 0.010, 0.009, lamp]], lamp);
  const panel = profiledSlab({
    w: width, d: front - rear, t: thickness, rRear: 0.060, rFront: DSI_LID_CORNERS.rFront,
    rearEndRelief: { startX: collarStart, depth: barrelFront - rear },
    bevelBottom: 0.005, bevelTop: rimRoll, topRoll: [rimRoll, 0.012, rimRoll],
    topRecesses: [camera, indicator], straightSegments: 10,
    offset: (x, z) => surface(x, z + centre),
    depthProfile: {
      sections: Array.from({ length: 25 }, (_, i) => rear * (1 - (i + 1) / 25) - centre),
      height: (y, z) => {
        const rearZ = Math.min(0, z + centre);
        const drop = radius - Math.sqrt(Math.max(0, radius ** 2 - rearZ ** 2));
        return y - drop * (y / thickness + 0.5);
      },
    },
  });
  // Keep the cover glass, painted field and cylindrical return tangent at
  // their boundaries, independent of how the pocketed face was triangulated.
  const { position, normal } = panel.attributes;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), z = position.getZ(i) + centre;
    // The outboard lip approaches the cap more closely than the collar cutout.
    const tip = THREE.MathUtils.smoothstep(Math.abs(x), width / 2 - 0.34, width / 2 - 0.10);
    const lip = 1 - THREE.MathUtils.smoothstep(z, barrelFront, barrelFront + 0.18);
    if (tip && lip) position.setZ(i, position.getZ(i) - 0.066 * tip * lip);
    if (z <= barrelFront + 0.020 && Math.abs(Math.abs(x) - collarStart) < 0.060) {
      position.setX(i, x + Math.sign(x) * collarSweep(z));
    }
    const rearZ = Math.min(0, z);
    const arcY = Math.sqrt(Math.max(0, radius ** 2 - rearZ ** 2));
    const drop = thickness / 2 + surface(x, z) + arcY - radius - position.getY(i);
    if (Math.abs(drop) < 1e-5) normal.setXYZ(i, 0, arcY / radius, rearZ / radius);
    // Use the quarter-round's tangent along the sides and around the free
    // corners. The long triangles in the flat field otherwise bias this blend.
    if (z > barrelFront + 0.060 && drop >= 0 && drop <= rimRoll + 1e-6) {
      const corner = DSI_LID_CORNERS.rFront;
      const dx = Math.max(0, Math.abs(x) - (width / 2 - corner));
      const dz = Math.max(0, z - (front - corner));
      const radial = Math.hypot(dx, dz);
      if (radial >= corner - rimRoll - 1e-6) {
        const ny = THREE.MathUtils.clamp(1 - drop / rimRoll, 0, 1);
        const outward = Math.sqrt(1 - ny * ny) / radial;
        normal.setXYZ(i, Math.sign(x) * dx * outward, ny, dz * outward);
      }
    }
    if (Math.abs(drop - glassDrop) < 1e-5 && Math.hypot(x - cameraX, z - cameraZ) <= cameraRadius) {
      normal.setXYZ(i, 0, 1, 0);
    }
  }
  return panel.translate(0, 0, centre - lidCentre);
}

// Short rotating collars cover the barrel between each fixed end and the
// central tongue. A small clearance on three sides outlines each collar.
export function dsiOuterCollar() {
  const r = radius - 0.002;
  const tip = barrelFront - 0.010;
  const profile = new THREE.Shape();
  profile.absarc(0, 0, r, Math.PI, Math.PI / 2, true);
  profile.lineTo(tip - 0.012, lidThickness / 2 - 0.007);
  profile.quadraticCurveTo(tip, lidThickness / 2 - 0.007, tip, lidThickness / 2 - 0.020);
  profile.lineTo(tip, 0.006);
  profile.lineTo(-r, 0.006);
  profile.closePath();
  const w = collarEnd - collarInnerEdge;
  const geometry = new THREE.ExtrudeGeometry(profile, { depth: w - 0.010, bevelEnabled: true,
    bevelThickness: 0.005, bevelSize: 0.001, bevelSegments: 3, curveSegments: 24,
  }).translate(0, 0, -(w - 0.010) / 2).rotateY(-Math.PI / 2);
  return dsiSweepBarrelEnds(geometry, DSI_OUTER_COLLAR_X);
}

export const DSI_OUTER_COLLAR_X = (collarInnerEdge + collarEnd) / 2;

// Keep the circular section through the windows. From there a quadratic
// joins the barrel tangent to the vertical shoulder beside the lid.
function skirtOffset(angle: number) {
  const start = 0.38, end = Math.PI / 2;
  const travel = DSI_SKIRT_TRAVEL * Math.cos(DSI_SKIRT_ANGLE);
  const shoulderY = 0.055;
  if (angle <= start) return { y: 0, z: 0 };
  if (angle >= end) {
    const blend = 1 - THREE.MathUtils.smoothstep(angle, end, Math.PI * 0.8);
    return { y: shoulderY * blend, z: travel * blend };
  }
  const startZ = radius * Math.sin(start), startY = radius * Math.cos(start);
  const endZ = radius + travel;
  const controlY = startY - (endZ - startZ) * Math.tan(start);
  const t = (angle - start) / (end - start), s = 1 - t;
  return {
    y: s * s * startY + 2 * s * t * controlY + t * t * shoulderY - radius * Math.cos(angle),
    z: endZ + s * s * (startZ - endZ) - radius * Math.sin(angle),
  };
}

// Section of the 144-sided knuckle beneath the windows. Interpolating the
// swept facets keeps the lens depth and projected slot length independent.
const ledSection = Array.from({ length: 48 }, (_, i) => {
  const angle = (i - 11) * Math.PI / 72;
  const offset = skirtOffset(angle);
  return {
    z: radius * Math.sin(angle) + offset.z,
    y: radius * Math.cos(angle) + offset.y,
  };
});

export function dsiLedSurface(_x: number, z: number) {
  let previous = ledSection[0];
  for (let i = 1; i < ledSection.length; i++) {
    const next = ledSection[i];
    if (next.z >= z) return THREE.MathUtils.lerp(previous.y, next.y, (z - previous.z) / (next.z - previous.z));
    previous = next;
  }
  return previous.y;
}

// Apply the shoulder profile proportionally through the rounded axial ends.
export function dsiKnuckleSkirt(geometry: THREE.BufferGeometry, centreX: number) {
  const { position, normal } = geometry.attributes;
  const side = Math.sign(centreX);
  const savedNormals = normal.clone();
  const moved: number[] = [];
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i), z = position.getZ(i);
    const angle = Math.atan2(z, y);
    const x = position.getX(i);
    const absX = Math.abs(x + centreX);
    const offset = skirtOffset(angle);
    const tip = THREE.MathUtils.smoothstep(absX, width / 2 - 0.34, width / 2 - 0.10);
    const skirtScale = (1 - 0.6 * tip) * Math.min(1, Math.hypot(y, z) / radius);
    // Carry the forward shoulder out to the flat end face. Its short return
    // fills the space beside the closed lid and clears the lip below the axle.
    const forward = Math.max(0, z / radius);
    const returnZ = 0.020 * tip * forward * THREE.MathUtils.smoothstep(y, -0.30, 0.06);
    const sweptZ = z + offset.z * skirtScale + returnZ;
    const joint = 1 - THREE.MathUtils.smoothstep(absX, collarEnd + 0.02, collarEnd + 0.24);
    const shift = side * joint * jointOffset(z);
    if (!offset.z && !offset.y && !returnZ && !shift) continue;
    position.setX(i, x + shift);
    position.setY(i, y + offset.y * skirtScale);
    position.setZ(i, sweptZ);
    moved.push(i);
  }
  geometry.computeVertexNormals();
  // Keep the lathed cap normals outside the swept arc.
  for (const i of moved) savedNormals.setXYZ(i, normal.getX(i), normal.getY(i), normal.getZ(i));
  geometry.setAttribute("normal", savedNormals);
  return geometry;
}
