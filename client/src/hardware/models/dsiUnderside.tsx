import { useEffect, useMemo } from "react";
import type { ConsoleModelProps } from "../types";
import { SlidingStylus } from "./parts";
import { geometryPart, persistentCache, useGeometryPart } from "./persistentMemo";
import * as THREE from "three";
import { canvasTexture, indexedMesh, roundedRectShape } from "../geometry";
import { DSI_DIMENSIONS } from "./dimensions";
import { dsiOuterBottomHeight } from "./dsiSurfaces";

const { width: W, depth: D, hingeRadius } = DSI_DIMENSIONS;
export const DSI_BASE_FRONT_RADIUS = W * 0.0315;
export const DSI_PAN_HEIGHT = 0.24;
const flapTop = 0.159, flapBottom = 0.532;
export const DSI_FLAP_CENTER_Z = (flapTop + flapBottom) * D / 2 - hingeRadius;
export const DSI_BASE_REAR_RADIUS = 0.252;
const roll = 0.085;
const cardLip = 0.018;
const cardClearance = 0.042;
const cardSeat = 0.245;
const cardFloor = 0.36;

type Loop = THREE.Vector2[];
type Section = [Loop, number | ((index: number) => number)];
// Quarter-circle cross sections shared by the shell and its inset bevels.
function quarterRoll(steps: number, section: (inset: number, rise: number) => Section): Section[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const angle = i * Math.PI / (2 * steps);
    return section(1 - Math.sin(angle), 1 - Math.cos(angle));
  });
}

enum Finish { Shell, Door, Well, Groove, Steel, BlackSteel, Plug, Card, Paper, Ink }

const point = (x: number, z: number) => new THREE.Vector2(x, z);
function circle(x: number, z: number, r: number) {
  return Array.from({ length: 40 }, (_, i) => point(x + r * Math.cos(i * Math.PI / 20), z + r * Math.sin(i * Math.PI / 20)));
}
function rect(l: number, t: number, r: number, b: number, radius: number) {
  const loop = roundedRectShape(r - l, b - t, radius, radius, [(l + r) / 2, (b + t) / 2]).getPoints(8);
  return loop.slice(0, -1);
}

// Work in centimetres from the upper-left of the underside photo. An inset
// at the outside edge follows the shell roll. An inset at the joint fits the insert.
function card(edge: number, inset: number) {
  const l = W * 0.375 + inset, r = W - l, shoulder = D * 0.025 - inset, tip = D * 0.067 - inset;
  const path = new THREE.Path();
  path.moveTo(l, edge);
  path.lineTo(l, shoulder - 0.045);
  path.quadraticCurveTo(l, shoulder, l + 0.05, shoulder);
  path.lineTo(W * 0.412, shoulder);
  path.bezierCurveTo(W * 0.425, shoulder, W * 0.449, tip, W / 2, tip);
  path.bezierCurveTo(W * 0.551, tip, W * 0.575, shoulder, W * 0.588, shoulder);
  path.lineTo(r - 0.05, shoulder);
  path.quadraticCurveTo(r, shoulder, r, shoulder - 0.045);
  path.lineTo(r, edge);
  return path.getPoints(12);
}
function sideOpening(edge: number, inset: number, top: number, bottom: number, end: number, radius: number, edgeRadius = 0) {
  const t = top * D + inset, b = bottom * D - inset, x = end * W - inset;
  const rad = radius - inset;
  const path = new THREE.Path();
  path.moveTo(edge + edgeRadius, b);
  path.lineTo(x - rad, b);
  path.quadraticCurveTo(x, b, x, b - rad);
  path.lineTo(x, t + rad);
  path.quadraticCurveTo(x, t, x - rad, t);
  path.lineTo(edge + edgeRadius, t);
  if (edgeRadius === 0) return path.getPoints(8);
  path.quadraticCurveTo(edge, t, edge, t + edgeRadius);
  path.lineTo(edge, b - edgeRadius);
  path.quadraticCurveTo(edge, b, edge + edgeRadius, b);
  return path.getPoints(8).slice(0, -1);
}
const flap = (edge: number, i: number) => sideOpening(edge, i, flapTop, flapBottom, 0.023, 0.091);
function grip(edge: number, i: number) {
  const top = D * 0.563 + i, bottom = D * 0.660 - i;
  const end = W * 0.133 - i, radius = (bottom - top) * 0.48;
  const path = new THREE.Path();
  path.moveTo(edge, bottom);
  path.lineTo(end - radius, bottom);
  const tangent = radius * 0.5523;
  path.bezierCurveTo(end - radius + tangent, bottom, end, bottom - radius + tangent, end, bottom - radius);
  path.lineTo(end, top + radius);
  path.bezierCurveTo(end, top + radius - tangent, end - radius + tangent, top, end - radius, top);
  path.lineTo(edge, top);
  return path.getPoints(8);
}
const socket = (edge: number, i: number) => sideOpening(edge, i, 0.576, 0.647, 0.082, 0.091);
const cap = (edge: number, i: number) => sideOpening(edge, i, 0.579, 0.644, 0.054, 0.064, 0.064 - i);

function shellRim(edge: number, joint: number) {
  const corner = (x: number, z: number, r: number, quadrant: number) => Array.from({ length: 11 }, (_, i) => {
    const a = Math.PI / 2 * (quadrant + i / 10);
    return point(x + (r - edge) * Math.cos(a), z + (r - edge) * Math.sin(a));
  });
  const f = DSI_BASE_FRONT_RADIUS, rearRadius = DSI_BASE_REAR_RADIUS;
  // Leave the finger scoop open. Its sloping surface continues the shell here.
  const gripEdge = grip(edge, joint);
  return [gripEdge[gripEdge.length - 1], ...flap(edge, joint), ...corner(rearRadius, rearRadius, rearRadius, 2),
    ...card(edge, -cardLip * edge / roll), ...corner(W - rearRadius, rearRadius, rearRadius, -1),
    ...corner(W - f, D - f, f, 0), ...corner(f, D - f, f, 1), gripEdge[0]];
}

const doorRect = (i: number) => rect(W * 0.765 + i, D * 0.081 + i, W * 0.985 - i, D * 0.972 - i, 0.23 - i);
const labelTop = 0.763, labelBottom = 0.850;
// The sticker sits inside the molded land, with clearance all around the paper.
const labelRim = 0.023;
const labelRect = (i: number) => rect(W * 0.357 + i - labelRim, D * labelTop + i - labelRim,
  W * 0.643 - i + labelRim, D * labelBottom - i + labelRim, 0.069 + labelRim - i);
function door(i: number) {
  const l = W * 0.765 + i, r = W * 0.985 - i;
  const t = D * 0.081 + i, b = D * 0.972 - i, rad = 0.23 - i;
  const path = new THREE.Path();
  // The screw tabs below the cover remain exposed at its two stepped corners.
  const sx = W * 0.780, upper = D * 0.114, lower = D * 0.942, pocket = 0.198 + i;
  const shoulder = 0.036;
  path.moveTo(sx + pocket + shoulder, t);
  path.lineTo(r - rad, t);
  path.absarc(r - rad, t + rad, rad, -Math.PI / 2, 0, false);
  path.lineTo(r, b - rad);
  path.absarc(r - rad, b - rad, rad, 0, Math.PI / 2, false);
  path.lineTo(sx + pocket + shoulder, b);
  path.quadraticCurveTo(sx + pocket, b, sx + pocket, b - shoulder);
  path.lineTo(sx + pocket, lower);
  path.absarc(sx, lower, pocket, 0, -Math.PI / 2, true);
  path.lineTo(l + shoulder, lower - pocket);
  path.quadraticCurveTo(l, lower - pocket, l, lower - pocket - shoulder);
  path.lineTo(l, upper + pocket + shoulder);
  path.quadraticCurveTo(l, upper + pocket, l + shoulder, upper + pocket);
  path.lineTo(sx, upper + pocket);
  path.absarc(sx, upper, pocket, Math.PI / 2, 0, true);
  path.lineTo(sx + pocket, t + shoulder);
  path.quadraticCurveTo(sx + pocket, t, sx + pocket + shoulder, t);
  // Arc tangencies can produce coincident samples as the inset changes.
  // Keep matching vertices on every ring of the panel bevel.
  return path.getPoints(10).slice(0, -1).filter((p, j, points) => j === 0 || p.distanceToSquared(points[j - 1]) > 1e-14);
}

const penZ = D * (0.571 + 0.652) / 2;
const shaftY = 0.219;
const shaftWidth = 0.196;
const shaftHeight = 0.128;
const capEdge = -0.040;
// Nintendo TWL-004 is approximately 92 mm from its outer cap to its tip.
const DSI_STYLUS_LENGTH = 9.2;
export const DSI_STYLUS_TRAVEL = DSI_STYLUS_LENGTH + 0.08;

function panGeometry(preview = false) {
  const pos: number[] = [], uv: number[] = [];
  const batches = Array.from({ length: Finish.Ink + 1 }, () => [] as number[]);
  function vertices(loop: Loop, height: Section[1]) {
    const start = pos.length / 3;
    for (const [i, p] of loop.entries()) {
      const h = typeof height === "number" ? height : height(i);
      const x = W / 2 - p.x, z = p.y - hingeRadius;
      pos.push(x, h - dsiOuterBottomHeight(x, z), z);
      uv.push(p.x / W, 1 - p.y / D);
    }
    return start;
  }
  function face(loop: Loop, h: number, finish: Finish, holes: Loop[] = [], upper = false) {
    const start = vertices(loop, h);
    for (const hole of holes) vertices(hole, h);
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(loop, holes)) batches[finish].push(start + a, start + (upper ? b : c), start + (upper ? c : b));
  }
  function loft(sections: Section[], finish: Finish, inside = false, closed = true) {
    const starts = sections.map(([loop, h]) => vertices(loop, h));
    const n = sections[0][0].length, indices = batches[finish];
    for (let row = 1; row < starts.length; row++) {
      for (let i = 0; i < (closed ? n : n - 1); i++) {
        const j = (i + 1) % n, a = starts[row - 1], b = starts[row];
        if (inside) indices.push(a + i, b + i, a + j, a + j, b + i, b + j);
        else indices.push(a + i, a + j, b + i, a + j, b + j, b + i);
      }
    }
    return starts;
  }
  // The narrower round shaft is visible between the pull tab and the socket wall.
  function shaftSection(x: number, radius: number, first = -0.5, steps = 40): Section {
    const angles = Array.from({ length: steps + 1 }, (_, i) => (first + i / 20) * Math.PI);
    return [angles.map(a => point(x, penZ + radius * shaftWidth * Math.sin(a))),
      i => shaftY - radius * shaftHeight * Math.cos(angles[i])];
  }
  // The pen is built first so each of its meshes has zero-based vertex indices.
  function takePenGeometry() {
    return indexedMesh(pos.splice(0), batches[Finish.Door].splice(0), uv.splice(0));
  }
  const outer = W * 0.048, inner = W * 0.079;
  function shaftHalf(start: number) {
    loft([shaftSection(outer, 1, start, 20), shaftSection(inner, 1, start, 20)], Finish.Door, false, false);
  }
  shaftHalf(-0.5);
  insert(cap, 0.004, 0.012, Finish.Door, [], capEdge);
  const pullTab = takePenGeometry();

  // Only show the concealed surfaces once the stylus begins leaving its socket.
  shaftHalf(0.5);
  const tip = DSI_STYLUS_LENGTH + capEdge;
  loft([shaftSection(inner, 1), shaftSection(tip - 0.48, 0.95),
    shaftSection(tip - 0.035, 0.17), shaftSection(tip, 0)], Finish.Door, false, false);
  face(cap(capEdge, 0.004), DSI_PAN_HEIGHT, Finish.Door, [], true);
  const shaft = takePenGeometry();

  const screws = [[0.150, 0.115, 0.205], [0.040, 0.930, 0.199]];
  const shellBore = 0.211;
  const plugs = [0.320, 0.680];
  const dimples = [0.016, 0.984];
  const dimpleRadius = 0.039, plug = 0.179;
  const land = grip(roll, -0.020);
  const outline = [...shellRim(roll, -0.020), ...land.slice(1, -1)];
  face(outline, 0, Finish.Shell, [doorRect(0), labelRect(0), ...screws.map(([u, v]) => circle(u * W, v * D, shellBore)),
    ...plugs.map(u => circle(u * W, D * 0.050, plug)), ...dimples.map(u => circle(u * W, D * 0.965, dimpleRadius))]);
  const rolls = preview ? 4 : 7;
  const rim = quarterRoll(rolls, (inset, rise) => [shellRim(roll * inset, -0.020 * inset), roll * rise]);
  const wall = shellRim(0, 0);
  const wallRows = loft([...rim, [wall, DSI_PAN_HEIGHT]], Finish.Shell, false, false);
  // Follow the perimeter and the roll so the grain has two varying axes on
  // the vertical sidewall. The printed underside still uses the photo axes.
  const rollLength = Math.PI * roll / 2;
  let around = 0;
  for (let i = 0; i < wall.length; i++) {
    if (i) around += wall[i].distanceTo(wall[i - 1]);
    for (const [row, start] of wallRows.entries()) {
      const uvIndex = (start + i) * 2;
      uv[uvIndex] = around / W;
      uv[uvIndex + 1] = (row > rolls ? rollLength + DSI_PAN_HEIGHT - roll : rollLength * row / rolls) / D;
    }
  }

  // The sidewall continues behind the narrow clearances around the edge inserts.
  face(card(0.002, -0.025), cardFloor, Finish.Well);
  for (const opening of [grip, flap]) face(opening(0.002, -0.025), DSI_PAN_HEIGHT, Finish.Well);

  // Each insert has its own lower edge return up to the unbroken sidewall.
  function insert(shape: (edge: number, i: number) => Loop, inset: number, h: number, finish: Finish, holes: Loop[] = [], outer = 0, floor = DSI_PAN_HEIGHT, edgeBreak = 0.014) {
    const reach = Math.min(roll, (floor - h) * 0.72);
    const levels = quarterRoll(6, (edge, rise) => [shape(outer + reach * edge, inset + edgeBreak * edge), h + reach * rise]);
    face(levels[0][0], h, finish, holes);
    // The notch path runs in the surrounding shell's direction.
    loft([...levels, [shape(outer, inset), floor]], finish, true);
  }
  insert(flap, 0.009, 0.004, Finish.Door, [], 0.003, DSI_PAN_HEIGHT, 0.023);
  const cardZ = D * 0.038;
  // The inside wall is drafted toward the recessed cartridge seat.
  loft([[card(0, 0), roll], [card(0, 0.006), cardSeat],
    [card(0, 0.006), cardFloor]], Finish.Groove, false, false);
  insert(card, cardClearance + 0.005, cardSeat, Finish.Card, [circle(W / 2, cardZ, 0.126)], 0, cardFloor, 0.009);
  // A gently dished finger land ends at the deeper rectangular stylus socket.
  const mouth = socket(roll, 0);
  // The deepest part is just beyond the tab. Keep the outer lip shallow
  // where the scoop meets the sidewall and the visible stylus shaft.
  const mouthDepth = mouth.map(p => 0.012 + 0.049 * THREE.MathUtils.smoothstep(p.x, W * 0.048, W * 0.082));
  const scoopSteps = preview ? 8 : 16;
  const scoop: Section[] = Array.from({ length: scoopSteps + 1 }, (_, i) => {
    const t = i / scoopSteps;
    return [land.map((p, j) => p.clone().lerp(mouth[j], t)), j => mouthDepth[j] * THREE.MathUtils.smootherstep(t, 0, 1)];
  });
  loft(scoop, Finish.Shell, false, false);
  const socketLip = socket(roll, 0.018);
  const socketFloor = socket(0, 0.028);
  const lipHeight = (j: number) => mouthDepth[j] + 0.014;
  loft([[mouth, j => mouthDepth[j]], [socketLip, lipHeight]], Finish.Shell, false, false);
  loft([[socketLip, lipHeight], [socketFloor, 0.218]], Finish.Groove, false, false);
  face(socketFloor, 0.218, Finish.Well);
  // Close the two short sections of the edge roll beside the stylus cap.
  // Each section runs from the shallow finger land down to the socket lip.
  for (const end of [0, land.length - 1]) {
    const side = quarterRoll(7, (inset, rise) => {
      const edge = roll * inset;
      const lip = grip(edge, -0.020 * inset)[end];
      const bed = socket(edge, 0)[end];
      const height = roll * rise;
      return [scoop.map((_, j) => lip.clone().lerp(bed, j / scoopSteps)), j => height + mouthDepth[end] * THREE.MathUtils.smootherstep(j / scoopSteps, 0, 1)];
    });
    loft([...side, [side[side.length - 1][0], DSI_PAN_HEIGHT]], Finish.Shell, end !== 0, false);
  }
  function screw(x: number, z: number, radius: number, h: number, depth: number, angle: number, metal = Finish.BlackSteel, recessed = false) {
    const ring = (s: number) => circle(x, z, radius * s);
    const bore = recessed ? shellBore : radius;
    const throat = bore * (recessed ? 0.93 : 0.82);
    const seat = recessed ? 0.69 : 0.80;
    const wall = recessed ? depth * 0.36 : 0.035;
    loft([[circle(x, z, bore), h], [circle(x, z, bore * (recessed ? 0.98 : 0.93)), h + 0.009], [circle(x, z, throat), h + wall]], Finish.Shell, true);
    loft([[circle(x, z, throat), h + wall], [ring(seat), h + depth]], recessed ? Finish.Well : Finish.Groove, true);
    const head = h + depth - 0.030;
    face(ring(seat), h + depth, Finish.Well);
    loft([[ring(0.53), head], [ring(seat - 0.10), head + 0.007], [ring(seat - 0.04), head + 0.015], [ring(seat - 0.03), h + depth]], metal);
    const cross = (s: number) => Array.from({ length: 4 }, (_, i) =>
      [[-0.086, -0.39], [0.086, -0.39], [0.086, -0.086]].map(([a, b]) =>
        point(a * radius * s, b * radius * s).rotateAround(point(0, 0), angle + i * Math.PI / 2).add(point(x, z)))).flat();
    const crossTop = cross(1), crossBottom = cross(0.72);
    const crossDepth = head + 0.022;
    face(ring(0.53), head, metal, [crossTop]);
    loft([[crossTop, head], [crossBottom, crossDepth]], Finish.Well, true);
    face(crossBottom, crossDepth, Finish.Well);
  }
  screw(W / 2, cardZ, 0.126, cardSeat, 0.077, 0.14);
  screws.forEach(([u, v, radius], i) => screw(u * W, v * D, radius, 0, 0.30, i ? -0.31 : 0.43, Finish.BlackSteel, true));
  for (const u of plugs) {
    const rim = (s: number) => circle(u * W, D * 0.050, plug * s);
    loft([[rim(1), 0], [rim(0.94), 0.012]], Finish.Groove, true);
    loft([[rim(0.88), 0.001], [rim(0.92), 0.004], [rim(0.94), 0.012]], Finish.Plug);
    face(rim(0.88), 0.001, Finish.Plug);
  }
  for (const u of dimples) {
    const dimple = (r: number) => circle(u * W, D * 0.965, r);
    loft([[dimple(dimpleRadius), 0], [dimple(0.030), 0.007], [dimple(0.019), 0.028]], Finish.Shell, true);
    face(dimple(0.019), 0.028, Finish.Groove);
  }

  const screwX = W * 0.780, screwZ = [D * 0.114, D * 0.942];
  const doorSeatDepth = 0.018;
  loft([[doorRect(0), 0], [doorRect(0.003), 0.008], [doorRect(0.004), doorSeatDepth]], Finish.Groove, true);
  const doorSeat = door(0.009);
  face(doorRect(0.004), doorSeatDepth, Finish.Shell, [doorSeat, ...screwZ.map(z => circle(screwX, z, 0.163))]);
  face(doorSeat, doorSeatDepth, Finish.Groove);
  const doorEdge = quarterRoll(5, (inset, rise) => [door(0.010 + 0.004 * inset), 0.001 + 0.004 * rise]);
  loft(doorEdge, Finish.Door);
  loft([doorEdge[5], [door(0.010), doorSeatDepth]], Finish.Groove);
  face(doorEdge[0][0], 0.001, Finish.Door);
  screwZ.forEach((z, i) => screw(screwX, z, 0.163, doorSeatDepth, 0.103, i ? 0.32 : -0.27, Finish.Steel));

  loft([[labelRect(0), 0], [labelRect(0.015), 0.008], [labelRect(0.023), 0.021]], Finish.Shell, true);
  face(labelRect(0.023), 0.021, Finish.Groove);
  face(labelRect(0.034), 0.015, Finish.Paper);
  const legends = [[0.423, 0.076, 0.577, 0.204], [0.697, 0.028, 0.779, 0.072], [0.290, 0.403, 0.710, 0.436]];
  for (const [left, top, right, bottom] of legends) {
    face(rect(W * left, D * top, W * right, D * bottom, 0.01), -0.001, Finish.Ink);
  }

  const g = indexedMesh(pos, batches.flat(), uv);
  let start = 0;
  batches.forEach((indices, material) => { g.addGroup(start, indices.length, material); start += indices.length; });
  return { pan: g, pullTab, shaft };
}

const built = persistentCache("dsiUnderside");
export const dsiPanPart = geometryPart(built, "pan", panGeometry);
function legends(light: boolean) {
  // The artwork uses the same photo-coordinate UVs as its molded seats.
  const w = 2048, h = Math.round(w * D / W);
  return canvasTexture(w, h, g => {
    g.fillStyle = g.strokeStyle = light ? "#6c655c" : "#dedbd5";
    g.textAlign = "center";
    g.font = "500 31px Arial";
    g.fillText("SLOT-1", w / 2, h * 0.105);
    g.font = "600 20px Arial";
    g.fillText("PUSH CARD TO EJECT", w / 2, h * 0.133);
    const x = w / 2, y = h * 0.143;
    g.lineWidth = 3;
    g.strokeRect(x - 18, y, 36, 36);
    g.fillRect(x - 18, y + 25, 36, 11);
    g.save();
    g.globalCompositeOperation = "destination-out";
    const arrow = (halfWidth: number, top: number, bottom: number) => {
      g.beginPath();
      g.moveTo(x - halfWidth, y + top);
      g.lineTo(x + halfWidth, y + top);
      g.lineTo(x, y + bottom);
      g.fill();
    };
    arrow(6, 27, 33);
    g.restore();
    g.fillRect(x - 10, y + 42, 20, 4);
    arrow(11, 51, 64);
    g.textAlign = "left";
    g.font = "500 29px Arial";
    const dcX = w * 0.702, dcY = h * 0.060;
    g.fillText("4.6V", dcX, dcY);
    const symbol = dcX + g.measureText("4.6V").width + 7;
    g.fillRect(symbol, dcY - 17, 24, 2.4);
    for (let i = 0; i < 3; i++) g.fillRect(symbol + i * 9, dcY - 10, 6, 2.4);
    g.fillText("IN", symbol + 31, dcY);
    g.textAlign = "center";
    g.font = "600 34px Arial";
    g.fillText("DualScreen   TWL-001", w / 2, h * 0.431);
  });
}
function serialPaper() {
  const texture = canvasTexture(800, 138, g => {
    g.fillStyle = "#f0eee6"; g.fillRect(0, 0, 800, 138);
    g.fillStyle = "#231f20";
    const serial = "TW481632709";
    // Code 39 bar widths, in the printed order *TW481632709*.
    const patterns = [0x094, 0x016, 0x1c0, 0x031, 0x124, 0x121, 0x070, 0x160, 0x061, 0x025, 0x034, 0x064, 0x094];
    const barWidth = 628;
    const unit = barWidth / (patterns.length * 14.5 - 1);
    let x = (800 - barWidth) / 2;
    for (const pattern of patterns) {
      for (let i = 0; i < 9; i++) {
        const width = unit * (pattern & (1 << (8 - i)) ? 2.5 : 1);
        if (i % 2 === 0) g.fillRect(x, 17, width, 43);
        x += width;
      }
      x += unit;
    }
    g.font = "bold 49px monospace";
    g.textAlign = "center";
    const advance = 41;
    [...serial].forEach((ch, i) => g.fillText(ch, 400 + (i - 5) * advance, 111));
    g.strokeStyle = g.fillStyle; g.lineWidth = 3;
    g.strokeRect(400 + 5 * advance - 19, 72, 38, 45);
  });
  const labelHeight = labelBottom - labelTop;
  texture.repeat.set(1 / 0.286, 1 / labelHeight);
  texture.offset.set(-0.357 / 0.286, -(1 - labelBottom) / labelHeight);
  return texture;
}

export function DsiUnderside({ base, y, controls }: { base: THREE.MeshStandardMaterial; y: number; controls: ConsoleModelProps }) {
  const { pan, pullTab, shaft } = useGeometryPart(dsiPanPart);
  const materials = useMemo(() => {
    const grain = canvasTexture(192, 192, g => {
      const pixels = g.createImageData(192, 192);
      let seed = 157;
      for (let i = 0; i < pixels.data.length; i += 4) {
        seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
        const value = 234 + (seed >>> 24) * 0.034;
        pixels.data.set([value, value, value, 255], i);
      }
      g.putImageData(pixels, 0, 0);
    });
    grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
    grain.repeat.set(8, 8 * D / W);
    const plastic = (scale: number, roughness: number) => {
      const m = base.clone();
      m.color.multiplyScalar(scale * 1.16);
      m.map = m.bumpMap = grain;
      m.bumpScale = 0.001;
      m.roughness = roughness;
      return m;
    };
    const solid = (color: string, roughness: number, metalness = 0) =>
      new THREE.MeshStandardMaterial({ color, roughness, metalness });
    return [plastic(1, 0.72), plastic(1.08, 0.66), solid("#121114", 0.87),
      plastic(0.42, 0.79), solid("#756e66", 0.53, 0.25), solid("#484448", 0.55, 0.35),
      plastic(1.19, 0.56), plastic(0.70, 0.60),
      new THREE.MeshStandardMaterial({ map: serialPaper(), roughness: 0.82, emissive: "#30302e" }),
      new THREE.MeshStandardMaterial({ map: legends(base.color.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace).l > 0.56),
        transparent: true, depthWrite: false, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -1 })];
  }, [base]);
  useEffect(() => () => {
    for (const finish of [Finish.Paper, Finish.Ink, Finish.Shell]) materials[finish].map?.dispose();
    materials.forEach(m => m.dispose());
  }, [materials]);
  return <group position-y={y}>
    <mesh name="DSi underside" geometry={pan} material={materials} castShadow receiveShadow />
    <SlidingStylus name="DSi stylus" controls={controls} travel={DSI_STYLUS_TRAVEL}
      mouthX={W / 2} grip={pullTab} shaft={shaft} material={materials[Finish.Door]} />
  </group>;
}
