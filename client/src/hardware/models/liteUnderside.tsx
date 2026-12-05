import { bodyCutSamples } from "../geometry";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { BASE_BOTTOM, DEPTH, R, W } from "../dims";
import { canvasTexture, faceDecal, mergeRigidGeometry, mergeVertices } from "../geometry";
import { geometryPart, persistentCache, useGeometryPart } from "./persistentMemo";
import { NO_RAYCAST, ShoulderButton, type Press } from "./parts";
import { LITE_BASE_FRONT_RADIUS, LITE_BASE_REAR_RADIUS, LITE_BASE_WIDTH, liteBaseFrontSetback } from "./liteDeck";
import { liteOuterBottomHeight } from "./liteSurfaces";
import type { Button } from "../../os/types";

// The upper shell meets these moldings on the straight portion of the sidewall.
export const LITE_PAN_HEIGHT = 0.695;
const REAR = R + 0.374;
const END = W / 2 - 4.61;
const FRONT_LIP = R + 6.575;
const FILLER_END_GAP = 0.020;
const FILLER_LEFT = W / 2 - 3.10;
const FILLER_RIGHT = W / 2 + 3.12;
const ROLL = 0.12;
const PAN_ROLL = 0.187;
const PAN_ROLL_HEIGHT = 0.128;
const SEAM = 0.018;

type Point = THREE.Vector2;
type Corner = [x: number, z: number, rounding?: number];
type Profile = (edge: number, joint: number) => Point[];
type Ring = { points: Point[]; h: number };

// Coordinates are in cm from the top left of the underside photograph.
// Positive h goes into the case. All lips, floors and inserts use the same datum.
function vertex(p: Point, h: number) {
  const nominalX = W / 2 - p.x;
  const sideInset = (W - LITE_BASE_WIDTH) / 2 * THREE.MathUtils.smoothstep(Math.abs(nominalX), 6.23, 6.43);
  const x = nominalX - Math.sign(nominalX) * sideInset;
  const z = p.y - R - liteBaseFrontSetback(x) * THREE.MathUtils.smoothstep(p.y - R, 6.60, 6.72);
  return [x, BASE_BOTTOM + h, z];
}

function outline(corners: Corner[]) {
  const path: Point[] = [];
  const points = corners.map(([x, z]) => new THREE.Vector2(x, z));
  points.forEach((p, i) => {
    const r = corners[i][2];
    if (!r) { path.push(p); return; }
    const prev = points[(i + points.length - 1) % points.length];
    const next = points[(i + 1) % points.length];
    const a = p.clone().addScaledVector(prev.clone().sub(p).normalize(), r);
    const b = p.clone().addScaledVector(next.clone().sub(p).normalize(), r);
    const centre = a.clone().add(b).sub(p);
    const start = a.sub(centre);
    const end = b.sub(centre);
    const turn = Math.atan2(start.cross(end), start.dot(end));
    for (let j = 0; j <= 10; j++) {
      const angle = start.angle() + turn * j / 10;
      path.push(new THREE.Vector2(centre.x + r * Math.cos(angle), centre.y + r * Math.sin(angle)));
    }
  });
  return path;
}

// The small return arcs are tangent to both the main arc and the straight joint.
function scallop(cx: number, z: number, half: number, sag: number, fillet: number): Corner[] {
  const rise = Math.abs(sag);
  const radius = (half * half + rise * rise) / (2 * rise) - fillet;
  const angle = Math.atan2(half, radius + fillet - rise);
  const points: Corner[] = [];
  const point = (x: number, y: number) => points.push([cx + x, z + Math.sign(sag) * y]);
  for (let i = 0; i < 6; i++) {
    const a = angle * i / 6;
    point(-half + fillet * Math.sin(a), fillet * (1 - Math.cos(a)));
  }
  for (let i = 0; i <= 36; i++) {
    const a = angle * (i / 18 - 1);
    point(radius * Math.sin(a), rise - radius * (1 - Math.cos(a)));
  }
  for (let i = 1; i <= 6; i++) {
    const a = angle * (1 - i / 6);
    point(half - fillet * Math.sin(a), fillet * (1 - Math.cos(a)));
  }
  return points;
}

function circle(x: number, z: number, r: number) {
  return Array.from({ length: 40 }, (_, i) => {
    const a = i * Math.PI / 20;
    return new THREE.Vector2(x + r * Math.cos(a), z + r * Math.sin(a));
  });
}

function rect(x: number, z: number, w: number, d: number, r: number) {
  return outline([[x, z, r], [x + w, z, r], [x + w, z + d, r], [x, z + d, r]]);
}

function face(perimeter: Point[], h: number, holes: Point[][] = [], top = false) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([perimeter, ...holes].flatMap(loop => loop.flatMap(p => vertex(p, h))), 3));
  g.setIndex(THREE.ShapeUtils.triangulateShape(perimeter, holes).flatMap(([a, b, c]) => top ? [a, b, c] : [a, c, b]));
  g.computeVertexNormals();
  return g;
}

function walls(rings: Ring[], inside = false, closed = true, heightAt?: (p: Point, h: number) => number,
  omit?: (h: number, a: Point, b: Point) => boolean) {
  const g = new THREE.BufferGeometry();
  const n = rings[0].points.length;
  const indices: number[] = [];
  for (let row = 1; row < rings.length; row++) {
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      if (omit?.(rings[row - 1].h, rings[row].points[i], rings[row].points[(i + 1) % n])) continue;
      const a = (row - 1) * n + i;
      const b = (row - 1) * n + (i + 1) % n;
      indices.push(a, b, a + n, b, b + n, a + n);
    }
  }
  if (inside) indices.reverse();
  g.setIndex(indices);
  g.setAttribute("position", new THREE.Float32BufferAttribute(rings.flatMap(r => r.points.flatMap(p => vertex(p, heightAt ? heightAt(p, r.h) : r.h))), 3));
  g.computeVertexNormals();
  return g;
}

function molding(profile: Profile, h = 0, depth = LITE_PAN_HEIGHT, roll = ROLL, rollHeight = roll, sections: number[] = []) {
  // Extra radial sections resolve the narrow lip where the thumb dish meets the cartridge joint.
  const levels = [...Array.from({ length: 9 }, (_, i) => 1 - Math.cos(i * Math.PI / 16)), ...sections].sort((a, b) => a - b);
  const rings = levels.map(t => {
    const inset = 1 - Math.sqrt(t * (2 - t));
    return { points: profile(roll * inset, SEAM * inset), h: h + rollHeight * t };
  });
  // Keep the nominal parting line as the lower wall turns up into the deck.
  if (depth > 0.55 && h + rollHeight < 0.55) rings.push({ points: profile(0, 0), h: 0.55 });
  rings.push({ points: profile(0, 0), h: depth });
  return rings;
}

// The mold turns through a fuller radius at the four outside corners.
function cornerRoll(p: Point, h: number, faceHeight = 0) {
  if (h > faceHeight + PAN_ROLL_HEIGHT) return h;
  const distance = Math.max(Math.min(p.x, W - p.x), Math.min(p.y, DEPTH - p.y));
  const corner = 1 - THREE.MathUtils.smoothstep(distance, 0.43, 1.18);
  return h + (h - faceHeight) * 0.18 * corner;
}

const gripRear = R + 3.45;
const gripFront = R + 4.01;
const gripEnd = W * 0.088;
const scoopCenter = W / 2;
const scoopHalf = 1.31;
const scoopEdge = scallop(scoopCenter, 0, scoopHalf, R + 6.112 - FRONT_LIP, 0.17).reverse();
const mainPanel: Profile = (e, s) => {
  const z = FRONT_LIP - 0.009 - s;
  // At the face these cutouts flare out. At the sidewall they fit the inserts.
  const flare = e / PAN_ROLL;
  // Use a rounded lip and a concave floor beside the stylus. The outer
  // wall keeps its convex roll while the inner end of the notch flattens.
  const depthFraction = 1 - Math.sqrt(flare * (2 - flare));
  // Inverse smoothstep spaces the contour rings across the dish so its
  // slope tends to zero both on the pan and at the bottom of the pocket.
  const dish = 0.5 - Math.sin(Math.asin(1 - 2 * depthFraction) / 3);
  const gripTip = THREE.MathUtils.lerp(gripEnd + 0.86, gripEnd + 0.44, dish)
    - 0.402 * THREE.MathUtils.smoothstep(depthFraction, 0.88, 1);
  const gripRadius = THREE.MathUtils.lerp(0.38, 0.105, dish);
  const gripMargin = THREE.MathUtils.lerp(0.11, 0, dish);
  const mouthRadius = THREE.MathUtils.lerp(0.080, 0.038, dish);
  const gripFlank = (z: number): Corner[] => [0.25, 0.50, 0.75].map(t =>
    [THREE.MathUtils.lerp(e + mouthRadius, gripTip - gripRadius, t), z]);
  // The pan rolls into the scallop and ends vertically at the filler joint.
  // A tight entry radius opens into a gentler slope toward the straight edge.
  const scoopRun = THREE.MathUtils.smoothstep(depthFraction, 0.10, 1);
  return outline([
    [e, REAR + 0.009 + s * 0.25, 0.018], [W - e, REAR + 0.009 + s * 0.25, 0.018],
    [W - e, DEPTH - 1.18], [W - e, DEPTH - 0.78], [W - e, DEPTH - e, LITE_BASE_FRONT_RADIUS - e],
    [W - 0.78, DEPTH - e], [W - 1.18, DEPTH - e],
    [FILLER_RIGHT + FILLER_END_GAP + s, DEPTH - e, 0.020],
    [FILLER_RIGHT + FILLER_END_GAP + s, z, 0.032],
    ...scoopEdge.map(([x, offset]): Corner => [x, z + offset * (1 - scoopRun)]),
    [FILLER_LEFT - FILLER_END_GAP - s, z, 0.032],
    [FILLER_LEFT - FILLER_END_GAP - s, DEPTH - e, 0.020],
    [1.18, DEPTH - e], [0.78, DEPTH - e], [e, DEPTH - e, LITE_BASE_FRONT_RADIUS - e],
    [e, DEPTH - 0.78], [e, DEPTH - 1.18],
    [e, gripFront + gripMargin, mouthRadius], ...gripFlank(gripFront + gripMargin), [gripTip, gripFront + gripMargin, gripRadius],
    [gripTip, gripRear - gripMargin, gripRadius], ...gripFlank(gripRear - gripMargin).reverse(), [e, gripRear - gripMargin, mouthRadius],
  ]);
};

const band: Profile = (e, s) => {
  // A short radius at the exposed card lip meets the broader exterior rear roll.
  const height = ROLL - Math.sqrt(Math.max(0, ROLL * ROLL - (ROLL - e) ** 2));
  const lipRadius = 0.034;
  const lipInset = lipRadius - Math.sqrt(Math.max(0, lipRadius ** 2 - Math.max(0, lipRadius - height) ** 2));
  const ledge = DEPTH * 0.017 + lipInset;
  return outline([
    [END + 0.012 + s, e, 0.035],
    [W * 0.368, e], [W * 0.371, ledge],
    ...scallop(W / 2, ledge, W * 0.090, 0.335, 0.115),
    [W * 0.629, ledge], [W * 0.632, e],
    [W - END - 0.012 - s, e, 0.035],
    [W - END - 0.012 - s, REAR - s * 0.25, 0.035], [END + 0.012 + s, REAR - s * 0.25, 0.035],
  ]);
};

function shoulder(right: boolean): Profile {
  return (e, s) => {
    const inner = END - 0.011 - s;
    const jointZ = REAR - 0.040 - s * 0.20;
    const capEdge = (x: number) => jointZ - 0.030 * (1 - x / inner);
    const points = outline([[e, e, LITE_BASE_REAR_RADIUS - e], [0.78, e], [1.18, e], [inner, e, 0.04],
      [inner, capEdge(inner), 0.035], [1.18, capEdge(1.18)], [0.78, capEdge(0.78)], [e, capEdge(e), 0.05]]);
    return right ? points.reverse().map(p => new THREE.Vector2(W - p.x, p.y)) : points;
  };
}

const filler: Profile = e => {
  // The leading edge follows the shell roll. At the same height on the
  // other three edges a small chamfer breaks into a straight wall.
  const flare = e / PAN_ROLL;
  const height = PAN_ROLL_HEIGHT * (1 - Math.sqrt(flare * (2 - flare)));
  const chamfer = Math.max(0, 0.018 - height);
  const rear = FRONT_LIP + 0.025 + 0.147 * (1 - THREE.MathUtils.smoothstep(height, 0.039, 0.081));
  const front = DEPTH - 0.015 - 0.55 * e;
  const radius = Math.min(0.050, (front - rear) * 0.45);
  return outline([
    [FILLER_LEFT + chamfer, rear, radius], [FILLER_RIGHT - chamfer, rear, radius],
    [FILLER_RIGHT - chamfer, front, radius], [FILLER_LEFT + chamfer, front, radius],
  ]);
};

function door(inset: number) {
  const left = W / 2 + 2.397;
  const l = left + inset, r = W / 2 + 6.131 - inset;
  const t = R + 0.825 + inset, b = R + 6.378 - inset;
  const step = R + 4.238;
  const offset = 0.266;
  const bend = Array.from({ length: 19 }, (_, i): Corner => {
    const a = Math.PI * i / 18;
    const u = 1 - 2 * i / 18;
    const dx = -offset * Math.PI * Math.sin(a) / 2;
    const dz = -0.966 * u ** 2;
    const length = Math.hypot(dx, dz);
    return [left + offset * (1 + Math.cos(a)) / 2 - inset * dz / length,
      step + 0.161 * u ** 3 + inset * dx / length];
  });
  return outline([[l, t, 0.17 - inset], [r, t, 0.17 - inset], [r, b, 0.17 - inset],
    [l + offset, b, 0.16 - inset], ...bend]);
}

// Opening radii measured at the pan surface.
const shellScrews = [[W / 2 - 5.18, R + 0.95, 0.247], [W / 2 - 5.93, R + 6.14, 0.247]];
const batteryScrew = [W * 0.826, R + 6.11];
const FEET = [W / 2 - 3.525, W / 2 + 3.48];
const foot = (x: number, inset: number) => {
  const w = W * 0.04 - 2 * inset;
  const l = x - w / 2, r = x + w / 2;
  const t = R + 0.035 - w / 2, b = t + w;
  const top = Math.max(0.015, 0.216 - inset);
  const bottom = Math.max(0.012, 0.077 - inset);
  return outline([[l, t, top], [r, t, top], [r, b, bottom], [l, b, bottom]]);
};

// Split long triangles at the cross-sections before bending the shell. The
// cover, lands, fillets and wells then share exactly the same molded surface.
const sideSections = [0.6, 1.32, 1.93, 1.97, 2.04, 2.50, 2.75, 3.00, 3.1, 3.20, 3.25, 3.77, 3.81, 4.52, 4.62, 5.90, 6.05, 6.09, 6.14, 6.18, 6.22, 6.30, 6.38, 6.46, 6.52, 6.56, 6.59];
const widthSections = [...sideSections.map(x => -x).reverse(), ...sideSections];
const depthSections = [-0.47, -0.44, -0.40, -0.34, -0.27, -0.19, -0.10, 0,
  0.24, 0.29, 0.33, 0.36, 0.39, 0.42, 0.46, 0.50, 0.78, 4.96, 5.00, 5.05, 5.63, 5.67, 5.72,
  6.27, 6.34, 6.35, 6.42, 6.43, 6.48, 6.51, 6.59, 6.65, 6.71, 6.76, 6.80, 6.82, 6.84, 6.855, 6.87];

function formPan(geometry: THREE.BufferGeometry, preview: boolean) {
  const across = bodyCutSamples(widthSections, preview);
  const along = bodyCutSamples(depthSections, preview);
  const position = Array.from(geometry.attributes.position.array);
  const normal = Array.from(geometry.attributes.normal.array);
  const color = geometry.attributes.color && Array.from(geometry.attributes.color.array);
  const attributes = color ? [position, normal, color] : [position, normal];
  const indices: number[] = [];
  function section(polygon: number[], cuts: number[], axis: number, emit: (poly: number[]) => void) {
    for (const cut of cuts) {
      let min = Infinity, max = -Infinity;
      for (const i of polygon) {
        const c = position[3 * i + axis];
        if (c < min) min = c;
        if (c > max) max = c;
      }
      if (min >= cut) continue;
      if (max <= cut) break;
      const low: number[] = [], high: number[] = [];
      let prev = polygon[polygon.length - 1];
      for (const next of polygon) {
        const a = position[3 * prev + axis], b = position[3 * next + axis];
        if ((a - cut) * (b - cut) < 0) {
          const t = (cut - a) / (b - a);
          const i = position.length / 3;
          for (const attr of attributes) {
            for (let k = 0; k < 3; k++) attr.push(THREE.MathUtils.lerp(attr[3 * prev + k], attr[3 * next + k], t));
          }
          position[3 * i + axis] = cut;
          low.push(i);
          high.push(i);
        }
        if (b <= cut) low.push(next);
        if (b >= cut) high.push(next);
        prev = next;
      }
      emit(low);
      polygon = high;
    }
    emit(polygon);
  }
  const triangulate = (poly: number[]) => {
    for (let k = 2; k < poly.length; k++) indices.push(poly[0], poly[k - 1], poly[k]);
  };
  const source = geometry.getIndex()!;
  for (let i = 0; i < source.count; i += 3) {
    section([source.getX(i), source.getX(i + 1), source.getX(i + 2)], across, 0,
      poly => section(poly, along, 2, triangulate));
  }
  const n = new THREE.Vector3();
  for (let i = 0; i < position.length; i += 3) {
    const x = position[i], y = position[i + 1], z = position[i + 2];
    const h = y - BASE_BOTTOM;
    // Blend back to the unmodified parting line above the bottom roll.
    const weight = 1 - THREE.MathUtils.clamp(h / LITE_PAN_HEIGHT, 0, 1);
    const offset = liteOuterBottomHeight(x, z);
    const dy = h > 0 && h < LITE_PAN_HEIGHT ? 1 + offset / LITE_PAN_HEIGHT : 1;
    const ny = normal[i + 1] / dy;
    const dx = (liteOuterBottomHeight(x + 0.001, z) - liteOuterBottomHeight(x - 0.001, z)) / 0.002;
    const dz = (liteOuterBottomHeight(x, z + 0.001) - liteOuterBottomHeight(x, z - 0.001)) / 0.002;
    n.set(normal[i] + ny * dx * weight, ny, normal[i + 2] + ny * dz * weight).normalize().toArray(normal, i);
    position[i + 1] -= offset * weight;
    const sideDraft = THREE.MathUtils.smoothstep(Math.abs(x), 6.34, 6.61);
    position[i] -= 0.012 * sideDraft * (1 - THREE.MathUtils.smoothstep(h, 0.55, LITE_PAN_HEIGHT));
    // The lower molding has a drafted front wall below the deck joint.
    position[i + 2] -= 0.042 * THREE.MathUtils.smoothstep(z, 6.48, 6.80)
      * (1 - THREE.MathUtils.smoothstep(h, 0.55, LITE_PAN_HEIGHT));
  }
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  if (color) geometry.setAttribute("color", new THREE.Float32BufferAttribute(color, 3));
  geometry.setIndex(indices);
}

function mergeParts(parts: THREE.BufferGeometry[], rigid = false, preview = false) {
  const merged = mergeGeometries(parts)!;
  parts.forEach(g => g.dispose());
  if (!rigid) formPan(merged, preview);
  // Same texture density as the upper molding along the joint.
  const positions = merged.attributes.position;
  const uv = new THREE.Float32BufferAttribute(new Float32Array(positions.count * 2), 2);
  for (let i = 0; i < positions.count; i++) uv.setXY(i, positions.getX(i) * 0.09, positions.getZ(i) * 0.09);
  merged.setAttribute("uv", uv);
  const indexed = mergeVertices(merged);
  merged.dispose();
  return indexed;
}

export const LITE_STYLUS_Y = BASE_BOTTOM + 0.35;
export const LITE_STYLUS_Z = (gripRear + gripFront) / 2 - R;
const stylusLength = 8.75;
export const LITE_STYLUS_TRAVEL = stylusLength + 0.10;

// USG-004 overall dimensions, in cm. Both parts share the sidewall as their datum.
function stylusSurface(profile: number[][], segments: number, start = 0, arc = Math.PI * 2) {
  return new THREE.LatheGeometry(profile.map(([x, r]) => new THREE.Vector2(r, x)), segments, start, arc)
    .rotateZ(-Math.PI / 2);
}

export function liteStylus(preview: boolean) {
  const turn = (profile: number[][]) => stylusSurface(profile, preview ? 12 : 24);
  const stylus = turn([[-stylusLength, 0], [-8.72, 0.055], [-8.53, 0.092],
    [-8.46, 0.17], [-8.27, 0.206], [-1.12, 0.217]]);
  const stylusGrip = turn([[-1.12, 0.217], [-1.04, 0.238], [-0.94, 0.245],
    [-0.12, 0.245], [-0.04, 0.234], [0, 0.205], [0, 0]]);
  return { stylusGrip, stylus };
}

function makeUnderside(preview = false) {
  let rigid = false;
  const pieces: { rigid: boolean; geometry: THREE.BufferGeometry; finish: "shell" | "bore" | "panRoll" | "joint" | "sleeve" | "shade" | "foot" | "steel" | "nickel" | "black" }[] = [];
  type Finish = typeof pieces[number]["finish"];
  const add = (geometry: THREE.BufferGeometry, finish: Finish = "shell") => pieces.push({ geometry, finish, rigid });
  const mold = (rings: Ring[], holes: Point[][] = [], finish: Finish = "shell") => {
    add(face(rings[0].points, rings[0].h, holes), finish);
    add(walls(rings), finish);
  };
  const well = (x: number, z: number, radius: number, h: number, depth: number, screw: "case" | "battery" | "slot") => {
    const captive = screw === "battery";
    const profile = screw === "case"
      ? [[1, 0], [0.92, 0.015], [0.81, 0.040], [0.75, 0.064], [0.70, 0.11], [0.69, 0.42], [0.66, 1]]
      : [[1, 0], [0.95, 0.014], [0.90, 0.067], [0.80, 0.37], [0.70, 1]];
    const rings = profile.map(([scale, fraction]) =>
      ({ points: circle(x, z, radius * scale), h: THREE.MathUtils.lerp(h, depth, fraction) }));
    const boreFinish = captive ? "joint" : screw === "slot" ? "black" : "shade";
    if (screw === "case") {
      const bore = walls(rings, true);
      // Occlusion increases continuously down the taper, including in a face-on view.
      const colors = rings.flatMap((ring, i) => {
        const value = THREE.MathUtils.lerp(0.86, 0.19, Math.sqrt(profile[i][1]));
        return ring.points.flatMap(() => [value, value, value]);
      });
      bore.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
      add(bore, "bore");
    } else {
      add(walls(rings.slice(0, 3), true), boreFinish);
      add(walls(rings.slice(2), true), boreFinish);
    }
    add(face(rings[rings.length - 1].points, depth), boreFinish);
    const head = radius * (screw === "case" ? 0.64 : captive ? 0.78 : 0.58);
    const seat = depth - (captive ? 0.027 : 0.036);
    const cross = [[-0.53, -0.13], [-0.13, -0.13], [-0.13, -0.53], [0.13, -0.53], [0.13, -0.13], [0.53, -0.13],
    [0.53, 0.13], [0.13, 0.13], [0.13, 0.53], [-0.13, 0.53], [-0.13, 0.13], [-0.53, 0.13]];
    const triWing = [0, 1, 2].flatMap(arm =>
      [[0.13, -0.09], [0.46, -0.28], [0.59, -0.24], [0.58, -0.055], [0.23, 0.12]].map(([x, y]) =>
        new THREE.Vector2(x, y).rotateAround(new THREE.Vector2(), arm * 2 * Math.PI / 3).toArray()));
    const drive = (screw === "case" ? triWing : cross).map(([dx, dz]) => {
      return new THREE.Vector2(dx * head, dz * head).rotateAround(new THREE.Vector2(), 0.27).add(new THREE.Vector2(x, z));
    });
    const cap = circle(x, z, head * 0.88);
    const metal = captive ? "nickel" : screw === "slot" ? "black" : "steel";
    add(face(cap, seat, [drive]), metal);
    add(walls([{ points: cap, h: seat }, { points: circle(x, z, head), h: seat + 0.021 }]), metal);
    add(face(drive, seat + 0.022), "black");
    add(walls([{ points: drive, h: seat }, { points: drive, h: seat + 0.022 }], true), "shade");
  };
  // Interior sidewalls stop the insert and shoulder clearances from looking
  // straight through the shell in profile.
  const backing = outline([[0.055, REAR + 0.026, 0.025], [END + 0.048, REAR + 0.026, 0.030],
    [END + 0.048, 0.055, 0.04], [W / 2 - 1.80, 0.055], [W / 2 - 1.80, 0.66],
    [W / 2 + 1.80, 0.66], [W / 2 + 1.80, 0.055], [W - END - 0.048, 0.055, 0.04],
    [W - END - 0.048, REAR + 0.026, 0.03], [W - 0.055, REAR + 0.026, 0.025],
    [W - 0.055, DEPTH - 0.055, 0.41], [0.055, DEPTH - 0.055, 0.41]]);
  add(walls([{ points: backing, h: LITE_PAN_HEIGHT - 0.12 }, { points: backing, h: LITE_PAN_HEIGHT + 0.008 }]), "shade");
  // Close the back of the channels where the moldings meet.
  add(face(backing, LITE_PAN_HEIGHT), "shade");
  // A recessed return closes the shoulder joint just inside the bottom roll.
  for (const right of [false, true]) {
    const lip: Profile = e => {
      const x = 0.021 + e;
      return rect(right ? W - END - 0.019 : x, REAR - 0.079, END + 0.019 - x, 0.146, 0.018);
    };
    const returnRings = molding(lip, 0.031, LITE_PAN_HEIGHT, PAN_ROLL, PAN_ROLL_HEIGHT);
    add(face(returnRings[0].points, returnRings[0].h), "shade");
    add(walls(returnRings), "joint");
  }
  const pan = molding(mainPanel, 0, LITE_PAN_HEIGHT, PAN_ROLL, PAN_ROLL_HEIGHT,
    [0.12, 0.22, 0.35, 0.52, 0.65, 0.70, 0.735, 0.75, 0.765, 0.80, 0.86, 0.90, 0.94, 0.97]);
  const doorLip = [[-0.025, 0], [-0.018, 0.002], [-0.009, 0.008], [-0.003, 0.018]];
  add(face(pan[0].points, 0, [door(doorLip[0][0]), ...shellScrews.map(([x, z, r]) => circle(x, z, r))]));
  // Keep the outer wall round while the finger relief feathers into a shallower floor.
  const gripDepth = 0.080;
  const panWall = walls(pan, false, true, (p, h) => {
    if (Math.abs(p.x - scoopCenter) < scoopHalf && p.y >= R + 6.07 && p.y <= FRONT_LIP && h <= PAN_ROLL_HEIGHT) {
      // The thumb dish has a small radius at the shell and rises again at
      // the straight lip above the cartridge. Its floor is less than 1 mm deep.
      const t = h / PAN_ROLL_HEIGHT;
      return 0.103 * THREE.MathUtils.smoothstep(t, 0, 0.35)
        - 0.094 * THREE.MathUtils.smoothstep(t, 0.68, 0.75)
        + 0.078 * THREE.MathUtils.smoothstep(t, 0.75, 0.82);
    }
    if (p.x > W * 0.15 || p.y < gripRear - 0.16 || p.y > gripFront + 0.16 || h > PAN_ROLL_HEIGHT) return cornerRoll(p, h);
    return h * THREE.MathUtils.lerp(1, (0.045 + (gripDepth - 0.045) * THREE.MathUtils.smoothstep(p.x, 0.87, 1.40)) / PAN_ROLL_HEIGHT,
      THREE.MathUtils.smoothstep(p.x, PAN_ROLL, gripEnd * 0.44));
  }, (h, a, b) => h >= PAN_ROLL_HEIGHT - 1e-6 &&
    [a, b].every(p => p.x > 0.70 && p.x < 1.25 && p.y >= gripRear && p.y <= gripFront));
  // Contact shading follows the molded lip through both ends of the arc.
  // The flat pan and the broad floor of the thumb recess retain the shell finish.
  const colors = new THREE.Float32BufferAttribute(new Float32Array(panWall.attributes.position.count * 3), 3);
  let index = 0;
  for (const ring of pan) {
    const lip = THREE.MathUtils.smoothstep(ring.h, 0, 0.009) * (1 - THREE.MathUtils.smoothstep(ring.h, 0.023, 0.114));
    for (const point of ring.points) {
      const inArc = point.y <= FRONT_LIP && point.y >= FRONT_LIP - DEPTH * 0.07;
      const end = THREE.MathUtils.smoothstep(scoopHalf - Math.abs(point.x - scoopCenter), 0, 0.14);
      const shade = inArc ? 1 - 0.43 * end * lip : 1;
      colors.setXYZ(index++, shade, shade, shade);
    }
  }
  panWall.setAttribute("color", colors);
  add(panWall, "panRoll");
  for (const [x, z, r] of shellScrews) well(x, z, r, 0, 0.38, "case");

  // Fitted cover inside a stepped seat, including its captive screw.
  add(walls(doorLip.map(([inset, h]) => ({ points: door(inset), h })), true));
  const socket = [{ points: door(-0.003), h: 0.018 }, { points: door(-0.003), h: 0.033 },
    { points: door(0.007), h: 0.033 }, { points: door(0.009), h: 0.095 }];
  add(walls(socket, true), "shade");
  add(face(socket[3].points, socket[3].h), "shade");
  const cover = [[0.023, 0.004], [0.017, 0.006], [0.011, 0.012], [0.007, 0.023], [0.007, 0.035]]
    .map(([inset, h]) => ({ points: door(inset), h }));
  const [bx, bz] = batteryScrew;
  rigid = true;
  mold(cover, [circle(bx, bz, 0.181)]);
  well(bx, bz, 0.181, cover[0].h, 0.042, "battery");

  rigid = false;
  mold(molding(band, 0.009), FEET.map(x => foot(x, 0)));
  for (const x of FEET) {
    const seat = [[0, 0.009], [0.030, 0.012], [0.057, 0.017], [0.068, 0.027],
      [0.072, 0.050], [0.073, 0.112]].map(([inset, h]) => ({ points: foot(x, inset), h }));
    add(walls(seat.slice(0, 4), true));
    add(walls(seat.slice(3), true), "joint");
    add(face(seat[seat.length - 1].points, 0.112), "shade");
    const crown = [[0.128, 0.074], [0.106, 0.075], [0.092, 0.078], [0.083, 0.085],
      [0.076, 0.098], [0.075, 0.112]];
    mold(crown.map(([inset, h]) => ({ points: foot(x, inset), h })), [], "foot");
  }
  // Card socket behind the curved rear lip, with a central fastening boss.
  const rearPocket = rect(W / 2 - 1.76, 0.003, 3.52, 0.64, 0.028);
  mold([{ points: rearPocket, h: 0.81 }, { points: rearPocket, h: 0.85 }], [], "joint");
  const slotLedge = rect(W / 2 - 1.74, 0.002, 3.48, 0.158, 0.018);
  mold([{ points: slotLedge, h: 0.713 }, { points: slotLedge, h: 0.81 }], [], "joint");
  for (const x of [W / 2 - 1.22, W / 2 + 0.151]) {
    const mouth = rect(x, 0.164, 1.07, 0.43, 0.024);
    mold([{ points: mouth, h: 0.793 }, { points: mouth, h: 0.809 }], [], "black");
  }
  const bossZ = R - 0.228;
  const bossRadius = 0.168;
  const boss = circle(W / 2, bossZ, bossRadius);
  const bore = 0.106;
  add(face(boss, 0.713, [circle(W / 2, bossZ, bore)]), "black");
  add(walls([{ points: boss, h: 0.713 }, { points: boss, h: 0.81 }]), "shade");
  well(W / 2, bossZ, bore, 0.713, 0.821, "slot");
  // The insert follows the front shell roll, but has a much smaller chamfer
  // along its three mating edges. A recessed ledge closes the U-shaped joint.
  const fillerSeat: Profile = e => rect(FILLER_LEFT - 0.065, FRONT_LIP - 0.045,
    FILLER_RIGHT - FILLER_LEFT + 0.13, DEPTH - FRONT_LIP - 0.080 - 0.48 * e, 0.022);
  mold(molding(fillerSeat, PAN_ROLL_HEIGHT + 0.012, LITE_PAN_HEIGHT - 0.012, PAN_ROLL, PAN_ROLL_HEIGHT), [], "shade");
  mold(molding(filler, 0.012, LITE_PAN_HEIGHT - 0.029, PAN_ROLL, PAN_ROLL_HEIGHT));

  // The underside of the first 12 mm opens into the thumb recess. Farther
  // inboard a dark sleeve surrounds the shaft and closes just beyond its tip.
  const sleeveRadius = 0.278;
  const sleeve = (profile: number[][], arc: number) => stylusSurface(profile, preview ? 16 : 32, Math.PI, arc)
    .translate(LITE_BASE_WIDTH / 2, LITE_STYLUS_Y, LITE_STYLUS_Z).deleteAttribute("uv");
  rigid = true;
  add(sleeve([[-0.018, sleeveRadius], [-1.18, sleeveRadius]], Math.PI), "sleeve");
  add(sleeve([[-1.18, sleeveRadius], [-stylusLength - 0.12, sleeveRadius], [-stylusLength - 0.12, 0]], Math.PI * 2), "sleeve");
  const shoulders = [false, true].map(right => {
    const rings = molding(shoulder(right), 0.010, LITE_PAN_HEIGHT - 0.018, PAN_ROLL, PAN_ROLL_HEIGHT);
    const top = rings[rings.length - 1];
    return mergeParts([
      walls(rings, false, true, (p, h) => cornerRoll(p, h, rings[0].h)),
      face(rings[0].points, rings[0].h),
      face(top.points, top.h, [], true),
    ]);
  });
  const finishes = [...new Set(pieces.map(p => p.finish))];
  return {
    pieces: finishes.map(finish => {
      // Form the flexible pan sections before combining them with the rigid pieces.
      const sections = [false, true].flatMap(fixed => {
        const group = pieces.filter(p => p.finish === finish && p.rigid === fixed);
        return group.length ? [mergeParts(group.map(p => p.geometry), fixed, preview)] : [];
      });
      const geometry = sections.length === 1 ? sections[0] : mergeRigidGeometry(sections);
      // Keep the low-poly bore round along its full length in the preview bake.
      if (preview && finish === "sleeve") geometry.userData.previewLockMaterial = 0;
      return { finish, geometry };
    }),
    shoulders,
  };
}

function markings(dark: boolean) {
  return canvasTexture(2048, 1138, g => {
    g.scale(2048, 1138);
    g.fillStyle = dark ? "rgba(230,230,225,.68)" : "rgba(91,90,82,.52)";
    g.textAlign = "center";
    function label(text: string, x: number, z: number, size: number, font = "Arial, sans-serif", weight = 400) {
      g.save();
      g.translate(x, z);
      g.scale(1 / 2048, 1 / 1138);
      g.font = `${weight} ${size}px ${font}`;
      g.fillText(text, 0, 0);
      g.restore();
    }
    g.save();
    g.translate(0, 0.01);
    const lightFont = '"Helvetica Neue", system-ui, sans-serif';
    label("SLOT-1", 0.5, 0.159, 31, lightFont, 300);
    label("PUSH CARD TO EJECT", 0.5, 0.188, 21.5);
    g.lineWidth = 0.0014;
    g.strokeStyle = g.fillStyle;
    g.beginPath();
    g.roundRect(0.4905, 0.197, 0.019, 0.034, [0.002, 0.002, 0, 0]);
    g.stroke();
    g.fillRect(0.4905, 0.224, 0.019, 0.012);
    g.fillRect(0.494, 0.243, 0.012, 0.0035);
    g.beginPath(); g.moveTo(0.4945, 0.253); g.lineTo(0.5055, 0.253); g.lineTo(0.5, 0.264); g.fill();
    g.restore();
    label("5.2V ⎓ IN", 0.704, 0.163, 31.5, lightFont, 300);
    label("DualScreen   USG-001", 0.5, 0.705, 35, lightFont, 600);
    label("SLOT-2", 0.5, 0.885, 30, lightFont, 300);

    // A fictional serial on thin, slightly warm label stock.
    g.fillStyle = "#ecebe6";
    g.beginPath(); g.roundRect(0.355, 0.748, 0.29, 0.080, 0.004); g.fill();
    g.fillStyle = "#fffefa";
    g.beginPath(); g.roundRect(0.35535, 0.7486, 0.2893, 0.0788, 0.0035); g.fill();
    g.fillStyle = "#363638";
    let bar = 0.377, seed = 173;
    while (bar < 0.623) {
      seed = seed * 48271 % 2147483647;
      const width = (1 + seed % 4) * 0.00078;
      g.fillRect(bar, 0.757, width, 0.026);
      bar += width + (1 + (seed >> 4) % 3) * 0.00078;
    }
    label("UG3184207", 0.496, 0.818, 33, "monospace");
    label("6", 0.547, 0.818, 32, "monospace");
    g.lineWidth = 0.0012;
    g.strokeStyle = g.fillStyle;
    g.strokeRect(0.541, 0.793, 0.012, 0.030);
  });
}

const built = persistentCache("liteUnderside");
export const litePanPart = geometryPart(built, "pan", makeUnderside);
export const litePanDecalPart = geometryPart(built, "decal", () =>
  faceDecal(W, DEPTH, (x, z) => liteOuterBottomHeight(-x, z + DEPTH / 2 - R), 0, 0));

export function LiteUnderside({ shell, joint, shade, foot, steel, black, dark, held, press }: {
  shell: THREE.Material; joint: THREE.Material; shade: THREE.Material; foot: THREE.MeshStandardMaterial;
  steel: THREE.Material; black: THREE.Material; dark: boolean; held: ReadonlySet<Button>; press: Press;
}) {
  const model = useGeometryPart(litePanPart);
  const panRoll = useMemo(() => {
    const material = shell.clone();
    material.vertexColors = true;
    return material;
  }, [shell]);
  useEffect(() => () => panRoll.dispose(), [panRoll]);
  const bore = useMemo(() => new THREE.MeshStandardMaterial({
    color: foot.color, vertexColors: true, roughness: 0.92,
  }), [foot]);
  useEffect(() => () => bore.dispose(), [bore]);
  const rubber = useMemo(() => {
    const material = foot.clone();
    material.color.lerp(new THREE.Color(dark ? "#777675" : "#fffaf3"), dark ? 0.08 : 0.32);
    return material;
  }, [foot, dark]);
  useEffect(() => () => rubber.dispose(), [rubber]);
  const nickel = useMemo(() => new THREE.MeshStandardMaterial({ color: "#eeede8", roughness: 0.4, metalness: 0.25 }), []);
  useEffect(() => () => nickel.dispose(), [nickel]);
  const print = useMemo(() => markings(dark), [dark]);
  const decal = useGeometryPart(litePanDecalPart);
  useEffect(() => () => print.dispose(), [print]);
  const finishes = { shell, bore, panRoll, joint, shade, sleeve: shade, foot: rubber, steel, nickel, black };
  return <group>
    {model.pieces.map(({ geometry, finish }) => <mesh key={finish} geometry={geometry} material={finishes[finish]} castShadow receiveShadow raycast={NO_RAYCAST} />)}
    {(["R", "L"] as const).map((id, i) => <ShoulderButton key={id} id={id} geometry={model.shoulders[i]} material={shell} position={[0, 0, 0]} held={held.has(id)} press={press} />)}
    <mesh geometry={decal} rotation-z={Math.PI} position={[0, BASE_BOTTOM - 0.003, DEPTH / 2 - R]} raycast={NO_RAYCAST}>
      <meshStandardMaterial map={print} transparent depthWrite={false} roughness={0.9} />
    </mesh>
  </group>;
}
