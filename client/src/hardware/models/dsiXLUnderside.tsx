import { useEffect, useMemo } from "react";
import { geometryPart, persistentCache, useGeometryPart } from "./persistentMemo";
import * as THREE from "three";
import { canvasTexture, indexedMesh, roundedRectShape } from "../geometry";
import type { ConsoleModelProps } from "../types";
import { SlidingStylus } from "./parts";
import { DSI_XL_DIMENSIONS, shoulderProfiles } from "./dimensions";
import { dsiXLOuterBottomHeight } from "./dsiXLSurfaces";

const { width: W, depth, hingeRadius } = DSI_XL_DIMENSIONS;
export const XL_PAN_REAR_RADIUS = 0.43;
const rearRadius = XL_PAN_REAR_RADIUS;
export const XL_BASE_FRONT_RADIUS = W * 0.060;
// The lower rear wall sits just forward of the shoulder caps and hinge.
export const XL_PAN_REAR_INSET = depth * 0.004;
const D = depth - XL_PAN_REAR_INSET;
const panRear = XL_PAN_REAR_INSET - hingeRadius;
const frontRadius = XL_BASE_FRONT_RADIUS;
const label = { left: 0.378, top: 0.813, right: 0.622, bottom: 0.883 };
const bodyZ = (fraction: number) => depth * fraction - XL_PAN_REAR_INSET;
const stylusZ = bodyZ(0.554);
// Nintendo's enclosed UTL-004 is 96 mm from the tip to the end of the grip.
const stylusLength = 9.6;
export const XL_STYLUS_TRAVEL = stylusLength + 0.12;
const floor = 0.035; // The rubber soles, rather than the plastic, touch the table.
const rollWidth = 0.27;
const minRollHeight = 0.207;
export const XL_PAN_HEIGHT = floor + minRollHeight;

// Locally flatten the return below the audio jack to leave its full opening clear.
const socketX = W * 0.38;
const socketCutsX = [-1.25, -0.62, 0.62, 1.25].map(offset => socketX + offset);
const socketCutsZ = [D / 2 - 1.3, D / 2 - 0.6];
function extraRollHeight(x: number, z: number) {
  const across = THREE.MathUtils.clamp((Math.abs(x - socketX) - 0.62) / 0.63, 0, 1);
  const back = THREE.MathUtils.clamp((D / 2 - z - 0.6) / 0.7, 0, 1);
  return (rollWidth - minRollHeight) * Math.max(across, back);
}
export function xlLowerWallProfile(thickness: number) {
  return {
    axis: "x" as const, sections: socketCutsX, crossSections: socketCutsZ,
    height: (y: number, z: number, x: number) =>
      y + extraRollHeight(x, z) * THREE.MathUtils.clamp(0.5 - y / thickness, 0, 1),
  };
}
const cornerSegments = 10; // Same chord endpoints as profiledSlab's sidewall.

type Loop = THREE.Vector2[];
const pt = (x: number, z: number) => new THREE.Vector2(x, z);
function rect(l: number, t: number, r: number, b: number, radius: number) {
  const points = roundedRectShape(r - l, b - t, radius, radius, [(l + r) / 2, (t + b) / 2]).getPoints(8);
  if (points[0].distanceToSquared(points[points.length - 1]) < 1e-12) points.pop();
  return points;
}
function circle(x: number, z: number, radius: number) {
  return Array.from({ length: 40 }, (_, i) => pt(x + radius * Math.cos(i * Math.PI / 20), z + radius * Math.sin(i * Math.PI / 20)));
}

// Photo coordinates run from the hinge to the front. Distance to the rounded
// silhouette determines the lower roll, including where the SD door wraps it.
function edgeDistance(x: number, z: number) {
  const r = z < D / 2 ? rearRadius : frontRadius;
  const dx = Math.abs(x - W / 2) - W / 2 + r;
  const dz = Math.abs(z - D / 2) - D / 2 + r;
  if (dx <= 0 || dz <= 0) return r - Math.max(dx, dz);
  const step = Math.PI / (2 * cornerSegments);
  const angle = Math.atan2(dz, dx);
  const normal = (Math.floor(angle / step) + 0.5) * step;
  const perimeter = r * Math.cos(step / 2) / Math.cos(angle - normal);
  return perimeter - Math.hypot(dx, dz);
}
function skin(x: number, z: number) {
  const u = THREE.MathUtils.clamp(1 - edgeDistance(x, z) / rollWidth, 0, 1);
  const rollHeight = minRollHeight + extraRollHeight(W / 2 - x, z - D / 2);
  return floor - dsiXLOuterBottomHeight(W / 2 - x, z + panRear) + rollHeight * (1 - Math.sqrt(1 - u * u));
}

enum Finish { Plastic, Joint, Interior, Rubber, Steel, Stylus, Sticker }
type Level = [loop: Loop, height: number, shade?: number];
const corner = (cx: number, cz: number, r: number, start: number) =>
  Array.from({ length: cornerSegments + 1 }, (_, i) => {
    const a = (start + i / cornerSegments) * Math.PI / 2;
    return pt(cx + r * Math.cos(a), cz + r * Math.sin(a));
  });
function makePan(preview = false) {
  const positions: number[] = [], uv: number[] = [], colors: number[] = [];
  const batches: number[][] = Array.from({ length: Finish.Sticker + 1 }, () => []);
  const capVertices: number[] = [];
  const vertex = (p: THREE.Vector2, h: number, shade = 1) => {
    const i = positions.length / 3;
    // Keep the lower roll out of the moving cap at the two rear corners.
    const side = Math.min(p.x, W - p.x);
    const closeToRear = 1 - THREE.MathUtils.smoothstep(p.y, 0.415, 0.82);
    const capEnd = W / 2 - shoulderProfiles.dsixl.inner;
    const relief = closeToRear * (1 - THREE.MathUtils.smoothstep(side, capEnd - 0.065, capEnd + 0.020));
    const x = W / 2 - p.x;
    const inset = 0.078 * closeToRear * (1 - THREE.MathUtils.smoothstep(side, 0.07, 0.29));
    positions.push(x - Math.sign(x) * inset, skin(p.x, p.y) + h, p.y + panRear + 0.133 * relief);
    uv.push(p.x / W, 1 - p.y / D);
    const tint = Math.round(255 * shade);
    colors.push(tint, tint, tint);
    return i;
  };
  // Split faces along the narrow perimeter roll before lifting their vertices.
  // This also bends the inserts and their seams around the same tangent.
  const cuts = (span: number, radius: number) => {
    const steps = preview ? 4 : 12;
    const stops = [0.002, 0.008, 0.02, 0.039, ...Array.from({ length: steps }, (_, i) => radius * (i + 1) / steps)];
    return [...new Set(stops.flatMap(s => [s, span - s]))].sort((a, b) => a - b);
  };
  const cutsX = cuts(W, frontRadius).concat(socketCutsX.map(x => W / 2 - x)).sort((a, b) => a - b);
  const cutsZ = cuts(D, frontRadius).concat(socketCutsZ.map(z => z + D / 2)).sort((a, b) => a - b);
  function split(poly: Loop, axis: "x" | "y", value: number) {
    const low: Loop = [], high: Loop = [];
    let a = poly[poly.length - 1];
    for (const b of poly) {
      if ((a[axis] < value && b[axis] > value) || (a[axis] > value && b[axis] < value)) {
        const p = a.clone().lerp(b, (value - a[axis]) / (b[axis] - a[axis]));
        p[axis] = value;
        low.push(p); high.push(p);
      }
      if (b[axis] <= value) low.push(b);
      if (b[axis] >= value) high.push(b);
      a = b;
    }
    return [low, high];
  }
  function cap(loop: Loop, h: number, finish: Finish, holes: Loop[] = [], shade = 1) {
    const points = [loop, ...holes].flat();
    const indices = batches[finish];
    for (const tri of THREE.ShapeUtils.triangulateShape(loop, holes)) {
      let polygons = [tri.map(i => points[i])];
      // Use the same cuts on both sides of every triangle edge. An edge
      // shared with the roll can extend well into the flat part of the pan.
      for (const [axis, cuts] of [["x", cutsX], ["y", cutsZ]] as const) {
        for (const value of cuts) {
          polygons = polygons.flatMap(poly => poly.some(p => p[axis] < value) && poly.some(p => p[axis] > value)
            ? split(poly, axis, value) : [poly]);
        }
      }
      for (const poly of polygons) {
        const first = vertex(poly[0], h, shade);
        for (let i = 1; i < poly.length; i++) vertex(poly[i], h, shade);
        for (let i = first; i < first + poly.length; i++) {
          capVertices.push(i);
          if (finish === Finish.Sticker) {
            uv[2 * i] = (uv[2 * i] - label.left) / (label.right - label.left);
            uv[2 * i + 1] = (uv[2 * i + 1] - (1 - label.bottom)) / (label.bottom - label.top);
          }
        }
        for (let i = 1; i < poly.length - 1; i++) indices.push(first, first + i + 1, first + i);
      }
    }
  }
  function loft(levels: Level[], finish: Finish, reverse = false, closed = true) {
    const starts = levels.map(([loop, h, shade]) => loop.map(p => vertex(p, h, shade)));
    const indices = batches[finish];
    for (let row = 1; row < starts.length; row++) {
      const a = starts[row - 1], b = starts[row];
      for (let i = 0; i < a.length - (closed ? 0 : 1); i++) {
        const j = (i + 1) % a.length;
        if (!reverse) indices.push(a[i], a[j], b[i], a[j], b[j], b[i]);
        else indices.push(a[i], b[i], a[j], a[j], b[i], b[j]);
      }
    }
  }

  // Open-edge contours are reused on both sides of each molded joint.
  const sideCut = (top: number, bottom: number, end: number, radius: number) => {
    const path = new THREE.Path();
    const t = top * D, b = bottom * D;
    path.moveTo(0, b);
    const tangent = end - radius;
    for (let i = 1; i <= 24; i++) path.lineTo(tangent * i / 24, b);
    path.quadraticCurveTo(end, b, end, b - radius);
    path.lineTo(end, t + radius);
    path.quadraticCurveTo(end, t, end - radius, t);
    for (let i = 1; i <= 24; i++) path.lineTo(tangent * (1 - i / 24), t);
    return path.getPoints(10);
  };
  function cardCut(inset: number) {
    const path = new THREE.Path();
    const t = bodyZ(0.034) - inset;
    const tip = bodyZ(0.059) - inset;
    const l = W * 0.392 + inset, r = W - l;
    path.moveTo(l, 0);
    for (let i = 1; i <= 16; i++) path.lineTo(l, (t - 0.055) * i / 16);
    path.quadraticCurveTo(l, t, l + 0.06, t);
    path.lineTo(W * 0.430, t);
    path.bezierCurveTo(W * 0.441, t, W * 0.459, tip, W / 2, tip);
    path.bezierCurveTo(W * 0.541, tip, W * 0.559, t, W * 0.571, t);
    path.lineTo(r - 0.06, t);
    path.quadraticCurveTo(r, t, r, t - 0.055);
    for (let i = 1; i <= 16; i++) path.lineTo(r, (t - 0.055) * (1 - i / 16));
    return path.getPoints(16);
  }
  const card = cardCut(0);
  const sdTop = bodyZ(0.174) / D, sdBottom = bodyZ(0.480) / D;
  const sd = sideCut(sdTop, sdBottom, W * 0.021, 0.15);
  // The ramp fades out over a longer run beyond the rounded end of the stylus.
  function roundStylusEnd(reach: number, halfWidth: number, tipRadius: number) {
    const tangent = reach - tipRadius;
    const lower = Array.from({ length: 25 }, (_, i) => pt(tangent * i / 24, stylusZ + halfWidth));
    const tip = Array.from({ length: 39 }, (_, i) => {
      const angle = Math.PI * (0.5 - (i + 1) / 40);
      return pt(tangent + tipRadius * Math.cos(angle), stylusZ + halfWidth * Math.sin(angle));
    });
    return [...lower, ...tip, ...lower.map(p => pt(tangent - p.x, stylusZ - halfWidth))];
  }
  function scoopInset(t: number) {
    const halfWidth = 0.383 - 0.174 * t;
    const reach = W * 0.111 - 0.66 * t;
    return roundStylusEnd(reach, halfWidth, halfWidth * (1.20 - 0.20 * t));
  }
  const scoop = scoopInset(0);
  const rearRight = corner(W - rearRadius, rearRadius, rearRadius, -1);
  const frontRight = corner(W - frontRadius, D - frontRadius, frontRadius, 0);
  const frontLeft = corner(frontRadius, D - frontRadius, frontRadius, 1);
  const rearLeft = corner(rearRadius, rearRadius, rearRadius, 2);
  const edge = [...card, ...rearRight, ...frontRight, ...frontLeft, ...scoop, ...sd, ...rearLeft];
  const feet = [[0.128, 0.102], [0.872, 0.102], [0.044, 0.924], [0.958, 0.924]];
  const bores = [0.347, 0.653];
  const boreZ = bodyZ(0.0645);
  const footRadius = 0.250, boreRadius = 0.220, screwPocketRadius = 0.222;
  const coverLeft = W * 0.757, screwX = W * 0.771;
  const screwZs = [bodyZ(0.241), bodyZ(0.781)];
  function battery(inset: number) {
    const left = coverLeft + inset, right = W * 0.980 - inset;
    const top = bodyZ(0.131) + inset, bottom = bodyZ(0.89) - inset;
    const r = 0.235 - inset, seatRadius = 0.227 + inset, fillet = 0.052 - inset;
    const outline = [
      ...corner(right - r, top + r, r, -1),
      ...corner(right - r, bottom - r, r, 0),
      ...corner(left + r, bottom - r, r, 1),
    ];
    // The straight left joint detours around both screw lands.
    for (const z of [...screwZs].reverse()) {
      outline.push(...corner(left + fillet, z + seatRadius + fillet, fillet, 2),
        ...Array.from({ length: 33 }, (_, i) => {
          const angle = Math.PI * (0.5 - i / 32);
          return pt(screwX + seatRadius * Math.cos(angle), z + seatRadius * Math.sin(angle));
        }),
        ...corner(left + fillet, z - seatRadius - fillet, fillet, 1));
    }
    return outline.concat(corner(left + r, top + r, r, 2));
  }
  const sticker = (inset: number) => rect(W * label.left + inset, D * label.top + inset,
    W * label.right - inset, D * label.bottom - inset * 1.7, 0.063 - inset);

  const stickerMargin = 0.046;
  cap(edge, 0, Finish.Plastic, [battery(0), sticker(-stickerMargin), ...feet.map(([u, v]) => circle(u * W, bodyZ(v), footRadius)),
    ...bores.map(u => circle(u * W, boreZ, boreRadius)), ...screwZs.map(z => circle(screwX, z, screwPocketRadius))]);

  function seat(outline: (inset: number) => Loop, gap: number, depth: number, closed = true) {
    loft([[outline(0), 0], [outline(gap * 0.26), 0.012], [outline(gap * 0.38), depth],
      [outline(gap * 0.74), depth], [outline(gap), 0.007]], Finish.Joint, closed, closed);
  }
  const sdInset = (i: number) => sideCut(sdTop + i / D, sdBottom - i / D, W * 0.021 - i, 0.15 - i);
  seat(sdInset, 0.031, 0.055, false);
  cap(sdInset(0.031), 0.007, Finish.Plastic);

  const ramp: Level[] = Array.from({ length: 17 }, (_, j) => {
    const t = j / 16;
    const eased = THREE.MathUtils.smoothstep(t, 0, 1);
    return [scoopInset(t), 0.15 * eased, 1 - 0.065 * eased];
  });
  loft(ramp, Finish.Plastic, false, false);
  const [scoopFloor, scoopDepth, scoopShade] = ramp[ramp.length - 1];
  cap(scoopFloor, scoopDepth, Finish.Plastic, [], scoopShade);
  const gripStart = positions.length / 3;
  const gripCapStart = capVertices.length;
  const stylus = (i: number) => roundStylusEnd(W * 0.060 - i, depth * 0.031 - i, depth * 0.031 - i);
  cap(stylus(0.063), 0.012, Finish.Stylus);
  loft([[stylus(0.063), 0.012], [stylus(0.043), 0.014], [stylus(0.021), 0.026],
    [stylus(0.013), 0.047]], Finish.Stylus, true, false);
  const gripPositions = positions.splice(gripStart * 3);
  colors.length = gripStart * 3;
  uv.length = gripStart * 2;
  const grip = indexedMesh(gripPositions, batches[Finish.Stylus].splice(0).map(i => i - gripStart));
  shadeCaps(grip, gripPositions, capVertices.splice(gripCapStart).map(i => i - gripStart));
  // The dark clearance around the grip belongs to the stationary finger recess.
  loft([[stylus(0.013), 0.047], [stylus(0), 0.077], [stylus(0), 0.155]], Finish.Joint, true, false);

  const cardZ = bodyZ(0.034);
  loft([[card, 0], [cardCut(0.009), 0.002], [cardCut(0.022), 0.016]], Finish.Plastic, false, false);
  loft([[cardCut(0.022), 0.016], [cardCut(0.035), 0.080], [cardCut(0.046), 0.11]], Finish.Joint, false, false);
  cap(cardCut(0.046), 0.11, Finish.Plastic, [circle(W / 2, cardZ, 0.151)], 0.67);

  function screw(x: number, z: number, radius: number, h: number, headScale: number, driveScale = 1, seatFinish = Finish.Interior) {
    const ring = (scale: number) => circle(x, z, radius * scale);
    loft([[ring(1), h], [ring(0.98), h + 0.009], [ring(headScale + 0.01), h + 0.050]], seatFinish, true);
    cap(ring(headScale + 0.01), h + 0.050, seatFinish);
    const cross = Array.from({ length: 4 }, (_, i) =>
      [[-0.093, -0.36], [0.093, -0.36], [0.087, -0.093]].map(([a, b]) =>
        pt(a * radius * driveScale, b * radius * driveScale).rotateAround(pt(0, 0), (i + 0.18) * Math.PI / 2).add(pt(x, z)))).flat();
    loft([[ring(headScale * 0.72), h + 0.018], [ring(headScale * 0.975), h + 0.027], [ring(headScale), h + 0.046]], Finish.Steel);
    cap(ring(headScale * 0.72), h + 0.018, Finish.Steel, [cross]);
    loft([[cross, h + 0.018], [cross, h + 0.045]], Finish.Interior, true);
    cap(cross, h + 0.046, Finish.Interior);
  }
  loft([[circle(W / 2, cardZ, 0.151), 0.11], [circle(W / 2, cardZ, 0.135), 0.18]], Finish.Interior, true);
  screw(W / 2, cardZ, 0.135, 0.18, 0.85, 0.72);
  for (const u of bores) {
    const ring = (s: number) => circle(u * W, boreZ, boreRadius * s);
    loft([[ring(1), 0], [ring(0.972), 0.001], [ring(0.925), 0.010],
      [ring(0.90), 0.026, 0.72]], Finish.Plastic, true);
    loft([[ring(0.90), 0.026, 0.72], [ring(0.885), 0.12, 0.16],
      [ring(0.86), 0.236, 0.05]], Finish.Plastic, true);
    cap(ring(0.86), 0.236, Finish.Plastic, [], 0.035);
  }
  for (const [u, v] of feet) {
    const ring = (s: number) => circle(u * W, bodyZ(v), s * footRadius);
    loft([[ring(1), 0], [ring(0.97), 0.007], [ring(0.94), 0.020], [ring(0.92), 0.020]], Finish.Joint, true);
    const sole = ring(0.20);
    cap(sole, -floor, Finish.Rubber);
    loft([[sole, -floor], [ring(0.48), -0.033], [ring(0.68), -0.027], [ring(0.82), -0.016],
      [ring(0.89), 0.001], [ring(0.92), 0.020]], Finish.Rubber);
  }

  const doorGap = 0.014;
  loft([[battery(0), 0], [battery(doorGap * 0.5), 0.017], [battery(doorGap), 0.004]], Finish.Joint, true);
  cap(battery(doorGap), 0.004, Finish.Plastic);
  for (const z of screwZs) {
    const ring = (r: number) => circle(screwX, z, r);
    loft([[ring(screwPocketRadius), 0], [ring(0.214), 0.002], [ring(0.202), 0.012],
      [ring(0.192), 0.035], [ring(0.188), 0.066, 0.90]], Finish.Plastic, true);
    screw(screwX, z, 0.188, 0.066, 0.94, 1, Finish.Interior);
  }

  loft([[sticker(-stickerMargin), 0], [sticker(-0.041), 0.004], [sticker(-0.032), 0.023],
    [sticker(-0.025), 0.044]], Finish.Plastic, true);
  cap(sticker(-0.025), 0.044, Finish.Plastic);
  cap(sticker(0), 0.034, Finish.Sticker);

  const geo = indexedMesh(positions, batches.flat(), uv);
  geo.setAttribute("color", new THREE.Uint8BufferAttribute(colors, 3, true));
  let start = 0;
  batches.forEach((indices, material) => { geo.addGroup(start, indices.length, material); start += indices.length; });
  shadeCaps(geo, positions, capVertices);

  // The inner barrel tapers to a rounded writing tip. Its wider end backs the curved grip.
  const profile = [[0, 0], [0.046, 0.055], [0.143, 0.41], [0.158, stylusLength - 0.82],
    [0.178, stylusLength - 0.66], [0.178, stylusLength - 0.28], [0.063, stylusLength - 0.055], [0, stylusLength - 0.04]];
  const shaft = new THREE.LatheGeometry(profile.map(([r, x]) => pt(r, x)), preview ? 12 : 24)
    .rotateZ(-Math.PI / 2).translate(W / 2 - stylusLength, 0.208, panRear + stylusZ);
  return { pan: geo, grip, shaft };
}

function shadeCaps(geo: THREE.BufferGeometry, positions: number[], capVertices: number[]) {
  const normals = geo.attributes.normal;
  const n = new THREE.Vector3();
  // The floor triangulation follows the openings. Its shading follows the mold,
  // so long triangles around a small hole do not change the perimeter highlight.
  for (const i of capVertices) {
    const x = W / 2 - positions[3 * i], z = positions[3 * i + 2] - panRear;
    const e = 0.0001;
    n.set(skin(x - e, z) - skin(x + e, z), -2 * e, skin(x, z + e) - skin(x, z - e)).normalize();
    normals.setXYZ(i, n.x, n.y, n.z);
  }
}

function shellPrint(color: THREE.Color, wall: THREE.Color) {
  const w = 2048, h = Math.round(w * D / W);
  return canvasTexture(w, h, g => {
    // Fine irregular grain in the molded plastic, in physical units across the face.
    const tile = document.createElement("canvas");
    tile.width = tile.height = 384;
    const ctx = tile.getContext("2d")!;
    const grain = ctx.createImageData(tile.width, tile.height);
    const rgb = color.clone().convertLinearToSRGB().toArray().map(c => c * 255);
    let seed = 3871;
    for (let i = 0; i < grain.data.length; i += 4) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const grainValue = seed / 0xffffffff - 0.5;
      for (let c = 0; c < 3; c++) grain.data[i + c] = rgb[c] + grainValue * (rgb[c] * 0.16 + 18);
      grain.data[i + 3] = 255;
    }
    ctx.putImageData(grain, 0, 0);
    g.fillStyle = g.createPattern(tile, "repeat")!;
    g.fillRect(0, 0, w, h);
    const ink = color.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace).l > 0.50 ? "#50493f" : "#e5d8c6";
    // Blend the colored floor into the existing sidewall around the return.
    const colorReturn = rollWidth * 0.65;
    for (let i = 0; i < 18; i++) {
      const inset = colorReturn * i / 18;
      const stroke = wall.clone().lerp(color, THREE.MathUtils.smoothstep(i / 18, 0, 1));
      g.strokeStyle = stroke.getStyle();
      g.lineWidth = colorReturn * w / W / 18 + 1;
      g.beginPath();
      g.roundRect(inset * w / W, inset * h / D, w - 2 * inset * w / W, h - 2 * inset * h / D,
        [rearRadius, rearRadius, frontRadius, frontRadius].map(r => Math.max(0, r - inset) * w / W));
      g.stroke();
    }
    // Contact shadow in the narrow clearance around the removable stylus end.
    g.save();
    g.scale(w / W, h / D);
    g.lineCap = "round";
    for (let i = 8; i > 0; i--) {
      g.strokeStyle = "rgba(26, 10, 15, 0.095)";
      g.lineWidth = 0.535 + i * 0.022;
      g.beginPath();
      g.moveTo(0, stylusZ);
      g.lineTo(W * 0.060 - 0.26, stylusZ);
      g.stroke();
    }
    g.restore();
    g.fillStyle = ink;
    g.save();
    g.textAlign = "center";
    g.font = "600 28px Arial";
    g.fillText("SLOT-1", w / 2, h * bodyZ(0.098) / D);
    g.font = "600 18px Arial";
    g.save();
    g.translate(w / 2, h * bodyZ(0.124) / D);
    g.scale(1.12, 1);
    g.fillText("PUSH CARD TO EJECT", 0, 0);
    g.restore();
    g.font = "500 25px Arial";
    const dcSymbol = (x: number, baseline: number) => {
      g.fillRect(x, baseline - 15, 21, 3);
      for (let i = 0; i < 3; i++) g.fillRect(x + 8 * i, baseline - 7, 5, 3);
    };
    const dcX = w * 0.745, dcY = h * bodyZ(0.083) / D;
    g.textAlign = "right";
    g.fillText("4.6V", dcX - 5, dcY);
    dcSymbol(dcX, dcY);
    g.textAlign = "left";
    g.fillText("IN", dcX + 27, dcY);

    g.translate(w / 2, 0);
    g.scale(1.15, 1);
    g.translate(-w / 2, 0);
    const cardX = w * 0.489, cardY = h * bodyZ(0.135) / D;
    g.fillRect(cardX, cardY, w * 0.022, h * 0.040);
    g.fillStyle = color.getStyle();
    g.fillRect(cardX + 4, cardY + 4, w * 0.022 - 8, h * 0.024);
    g.beginPath();
    g.moveTo(w * 0.497, cardY + h * 0.031);
    g.lineTo(w * 0.503, cardY + h * 0.031);
    g.lineTo(w / 2, cardY + h * 0.037);
    g.fill();
    g.fillStyle = ink;
    g.fillRect(w * 0.494, cardY + h * 0.045, w * 0.012, h * 0.004);
    g.beginPath(); g.moveTo(w * 0.494, cardY + h * 0.052); g.lineTo(w * 0.506, cardY + h * 0.052);
    g.lineTo(w / 2, cardY + h * 0.064); g.fill();
    g.restore();

    // The model and electrical data occupy the central pad-printed field.
    const printX = w * 0.271, printWidth = w * 0.456;
    const printTop = h * bodyZ(0.413) / D;
    const pitch = w * 0.0154;
    g.textAlign = "left";
    g.font = "600 27px Arial";
    g.fillText("DualScreen", printX, printTop);
    const lines = [
      "Power supply and battery information. RATING: 4.6V DC, 2.8W. BATTERY:",
      "Li-ion (UTL-003) 3.6–3.7V. ADAPTER INPUT: 4.6V DC, 900mA. Use the",
      "WAP-002 AC adapter to charge the rechargeable battery pack. Before",
      "replacing the pack, turn off the power and disconnect the AC adapter.",
      "Loosen the two captive screws on the battery cover and lift the cover.",
      "Align the contacts on the replacement pack with those in the compartment.",
      "Refit the battery cover and tighten both screws after installing the pack.",
      "UTL-001(USA)        MADE IN CHINA        C/UTL-USZ",
    ];
    lines.forEach((line, i) => g.fillText(line, printX, printTop + (1.65 + i) * pitch, printWidth));
  });
}

function serialLabel() {
  return canvasTexture(600, 108, g => {
    g.fillStyle = "#fafbf8";
    g.fillRect(0, 0, 600, 108);
    g.fillStyle = "#201f20";
    let seed = 173, x = 63;
    while (x < 537) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const bar = 1.8 + (seed >>> 16) % 6;
      g.fillRect(x, 19, bar, 33);
      x += bar + 1.8 + (seed >>> 8) % 4;
    }
    g.font = "32px monospace";
    g.textAlign = "center";
    const serial = "WW318640275";
    [...serial].forEach((char, i) => g.fillText(char, 300 + (i - 5) * 30, 89));
    g.strokeStyle = g.fillStyle;
    g.lineWidth = 2.5;
    g.strokeRect(437, 60, 26, 31);
  });
}

export function xlPanColor(shell: string, inner: string) {
  if (shell === "#651c2b") return "#673540";
  if (shell === "#4a3730") return "#9d897b";
  return inner;
}


const built = persistentCache("dsiXLUnderside");
export const dsiXLPanPart = geometryPart(built, "pan", makePan);
export function DsiXLUnderside({ shell, inner, y, controls }: { shell: string; inner: string; y: number; controls: ConsoleModelProps }) {
  const { pan, grip, shaft } = useGeometryPart(dsiXLPanPart);
  const materials = useMemo(() => {
    const color = new THREE.Color(xlPanColor(shell, inner));
    const wall = new THREE.Color(inner);
    const print = shellPrint(color, wall);
    const serial = serialLabel();
    const plastic = new THREE.MeshStandardMaterial({ map: print, vertexColors: true, roughness: 0.72 });
    const matte = (tint: THREE.ColorRepresentation, roughness: number, metalness = 0) =>
      new THREE.MeshStandardMaterial({ color: tint, roughness, metalness });
    return [plastic, matte(color.clone().multiplyScalar(0.29), 0.82), matte("#121014", 0.87),
      matte(color.clone().multiplyScalar(1.06), 0.32), matte("#57565a", 0.39, 0.18), matte(color, 0.35),
      new THREE.MeshStandardMaterial({ map: serial, emissiveMap: serial, emissive: "#999999", roughness: 0.83 })];
  }, [shell, inner]);
  useEffect(() => () => { materials.forEach(m => { m.map?.dispose(); m.dispose(); }); }, [materials]);
  return <group position-y={y}>
    <mesh name="XL lower shell" geometry={pan} material={materials} castShadow receiveShadow />
    <SlidingStylus name="DSi XL stylus" controls={controls} travel={XL_STYLUS_TRAVEL}
      mouthX={W / 2} grip={grip} shaft={shaft} material={materials[Finish.Stylus]} />
  </group>;
}
