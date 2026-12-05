import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { roundedRectShape } from "../geometry";
import type { CharmId } from "./catalog";

export const EYELET_Y = 0.59;
export const CHARM_RADIUS = 0.78;
export const CHARM_HALF_THICKNESS = 0.24;
const GOLD = "#e8bd70";
const CREAM = "#fff0d3";
const INK = "#39344c";

function polygon(points: readonly (readonly [number, number])[]) {
  const shape = new THREE.Shape();
  shape.moveTo(...points[0]);
  for (const point of points.slice(1)) shape.lineTo(...point);
  shape.closePath();
  return shape;
}

/** Merge all the molded parts, inlays and hardware into one vertex-coloured mesh. */
export function createCharm(id: CharmId) {
  const parts: THREE.BufferGeometry[] = [];
  const add = (geometry: THREE.BufferGeometry, tint: string) => {
    const part = geometry.index ? geometry.toNonIndexed() : geometry;
    if (part !== geometry) geometry.dispose();
    part.deleteAttribute("uv");
    const color = new THREE.Color(tint);
    const colors = new Float32Array(part.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) color.toArray(colors, i);
    part.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    parts.push(part);
  };
  const mold = (shape: THREE.Shape, color: string, depth: number, bevel: number, z = 0) => {
    const part = new THREE.ExtrudeGeometry(shape, {
      depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 12,
    });
    add(part.translate(0, 0, z - depth / 2), color);
  };
  const oval = (x: number, y: number, z: number, w: number, h: number, d: number, color: string, angle = 0) => {
    const part = new THREE.SphereGeometry(1, 12, 8).scale(w, h, d).rotateZ(angle).translate(x, y, z);
    add(part, color);
  };

  add(new THREE.TorusGeometry(0.104, 0.029, 7, 18).translate(0, EYELET_Y, 0), GOLD);
  if (id === "cat") oval(0, 0.451, 0, 0.064, 0.073, 0.075, GOLD);

  switch (id) {
    case "cat": {
      const head = new THREE.Shape();
      head.moveTo(-0.49, 0.09);
      head.lineTo(-0.43, 0.43);
      head.quadraticCurveTo(-0.41, 0.56, -0.32, 0.50);
      head.lineTo(-0.15, 0.36);
      head.quadraticCurveTo(0, 0.40, 0.15, 0.36);
      head.lineTo(0.32, 0.50);
      head.quadraticCurveTo(0.41, 0.56, 0.43, 0.43);
      head.lineTo(0.49, 0.09);
      head.bezierCurveTo(0.65, -0.43, -0.65, -0.43, -0.49, 0.09);
      mold(head, "#ae92d2", 0.24, 0.055);
      for (const side of [-1, 1]) {
        mold(polygon([[side * 0.23, 0.33], [side * 0.37, 0.45], [side * 0.39, 0.27]]), "#f8b7bc", 0.018, 0.012, 0.18);
        oval(side * 0.165, 0.06, 0.178, 0.045, 0.056, 0.018, INK);
        oval(side * 0.263, -0.045, 0.177, 0.066, 0.025, 0.013, "#f7b0b8");
      }
      oval(0, -0.016, 0.181, 0.037, 0.025, 0.02, CREAM);
      break;
    }
    case "star": {
      const star = (scale: number) => polygon(Array.from({ length: 10 }, (_, i) => {
        const a = Math.PI / 2 + i * Math.PI / 5;
        const r = scale * (i % 2 === 0 ? 0.55 : 0.30);
        return [Math.cos(a) * r, Math.sin(a) * r - 0.03] as const;
      }));
      mold(star(1), "#efaa4f", 0.24, 0.045);
      mold(star(0.78), "#ffd784", 0.026, 0.032, 0.159);
      oval(-0.12, 0.07, 0.207, 0.036, 0.092, 0.019, CREAM, -0.62);
      oval(-0.19, -0.013, 0.209, 0.025, 0.023, 0.014, CREAM);
      break;
    }
    case "heart": {
      const shape = polygon([
        [-0.48, 0.18], [-0.36, 0.18], [-0.36, 0.31], [-0.12, 0.31], [-0.12, 0.18], [0, 0.18],
        [0, 0.31], [0.34, 0.31], [0.34, 0.18], [0.47, 0.18], [0.47, -0.08], [0.34, -0.08],
        [0.34, -0.20], [0.22, -0.20], [0.22, -0.32], [0.10, -0.32], [0.10, -0.43], [-0.10, -0.43],
        [-0.10, -0.32], [-0.22, -0.32], [-0.22, -0.20], [-0.35, -0.20], [-0.35, -0.08], [-0.48, -0.08],
      ]);
      mold(shape, "#e77d9e", 0.25, 0.029);
      oval(0, 0.400, 0, 0.077, 0.143, 0.083, GOLD);
      add(new THREE.BoxGeometry(0.18, 0.085, 0.028).translate(-0.26, 0.17, 0.155), CREAM);
      add(new THREE.BoxGeometry(0.085, 0.085, 0.028).translate(-0.32, 0.086, 0.155), CREAM);
      break;
    }
    case "cartridge": {
      mold(polygon([[-0.50, -0.40], [0.50, -0.40], [0.50, 0.30], [0.33, 0.47], [-0.50, 0.47]]), "#44415b", 0.25, 0.044);
      mold(roundedRectShape(0.71, 0.41, 0.074), "#a5d6c4", 0.014, 0.013, 0.172);
      oval(-0.148, 0.063, 0.196, 0.103, 0.102, 0.012, CREAM);
      for (const y of [0.11, 0.009]) {
        add(new THREE.BoxGeometry(0.233, 0.028, 0.012).translate(0.12, y, 0.193), "#5c978b");
      }
      for (let i = -3; i <= 3; i++) {
        add(new THREE.BoxGeometry(0.061, 0.16, 0.025).translate(i * 0.111, -0.28, -0.168), GOLD);
      }
      break;
    }
    case "strawberry": {
      const fruit = new THREE.Shape();
      fruit.moveTo(0, -0.49);
      fruit.bezierCurveTo(-0.19, -0.48, -0.6, -0.06, -0.46, 0.22);
      fruit.bezierCurveTo(-0.37, 0.40, 0.37, 0.40, 0.46, 0.22);
      fruit.bezierCurveTo(0.60, -0.06, 0.19, -0.48, 0, -0.49);
      mold(fruit, "#e96977", 0.28, 0.065);
      oval(0, 0.435, 0, 0.086, 0.11, 0.07, "#539c80");
      for (const side of [-1, 1]) {
        const z = side * 0.207;
        oval(0, 0.26, z, 0.08, 0.13, 0.033, "#76b892");
        for (const x of [-0.13, 0.13]) oval(x, 0.30, z, 0.06, 0.15, 0.033, "#76b892", x * 8);
        for (const [x, y] of [[-0.27, 0.08], [0.04, 0.05], [0.28, 0.09], [-0.13, -0.15], [0.16, -0.16], [0, -0.31]]) {
          oval(x, y, z, 0.027, 0.047, 0.011, CREAM, x * 1.5);
        }
      }
      break;
    }
  }
  const geometry = mergeGeometries(parts)!;
  for (const part of parts) part.dispose();
  return geometry;
}
