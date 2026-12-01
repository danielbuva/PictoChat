import * as THREE from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/** All geometry here is procedural (original), built from simple profiles. */

/** Rounded rectangle centred at 0 with separate radii for the -Y ("rear") and +Y ("front") corners. */
export function roundedRectShape(w: number, h: number, rRear: number, rFront = rRear) {
  const s = new THREE.Shape();
  const x0 = -w / 2;
  const y0 = -h / 2;
  const x1 = w / 2;
  const y1 = h / 2;
  s.moveTo(x0 + rRear, y0);
  s.lineTo(x1 - rRear, y0);
  s.absarc(x1 - rRear, y0 + rRear, rRear, -Math.PI / 2, 0, false);
  s.lineTo(x1, y1 - rFront);
  s.absarc(x1 - rFront, y1 - rFront, rFront, 0, Math.PI / 2, false);
  s.lineTo(x0 + rFront, y1);
  s.absarc(x0 + rFront, y1 - rFront, rFront, Math.PI / 2, Math.PI, false);
  s.lineTo(x0, y0 + rRear);
  s.absarc(x0 + rRear, y0 + rRear, rRear, Math.PI, Math.PI * 1.5, false);
  return s;
}

/** Smooth an extrusion (merge seams, recompute normals) and give it planar XZ UVs in `uvScale` per cm. */
function finish(g: THREE.BufferGeometry, uvScale: number) {
  g.deleteAttribute("normal");
  g.deleteAttribute("uv");
  const m = mergeVertices(g, 1e-4);
  g.dispose();
  m.computeVertexNormals();
  const p = m.attributes.position;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    uv[i * 2] = p.getX(i) * uvScale + 0.5;
    uv[i * 2 + 1] = -p.getZ(i) * uvScale + 0.5;
  }
  m.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return m;
}

/**
 * A slab lying in XZ: width w (X), depth d (Z), thickness t (Y), centred at the origin.
 * Plan corners are rounded (rear = -Z, front = +Z) and every edge has a soft, tangent-continuous bevel.
 */
export function slabGeometry(w: number, d: number, t: number, rRear: number, rFront: number, bevel: number, uvScale = 0.09) {
  const shape = roundedRectShape(w - 2 * bevel, d - 2 * bevel, Math.max(0.02, rRear - bevel), Math.max(0.02, rFront - bevel));
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.001, t - 2 * bevel),
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 6,
    curveSegments: 14,
  });
  g.rotateX(Math.PI / 2); // shape +Y → +Z (front), extrusion → -Y
  g.center();
  return finish(g, uvScale);
}

/** D-pad cross with rounded arm ends and softly bevelled edges; lies in XZ, top at y = h. */
export function crossGeometry(len: number, arm: number, h: number) {
  const bevel = 0.05;
  const L = len / 2 - bevel;
  const w = arm / 2 - bevel;
  const rc = 0.07;
  const s = new THREE.Shape();
  const pts: [number, number][] = [];
  // One arm (pointing +Y), then rotate it four times.
  const arc = (cx: number, cy: number, a0: number, a1: number) => {
    for (let i = 0; i <= 5; i++) {
      const a = a0 + ((a1 - a0) * i) / 5;
      pts.push([cx + Math.cos(a) * rc, cy + Math.sin(a) * rc]);
    }
  };
  for (let k = 0; k < 4; k++) {
    const start = pts.length;
    pts.push([w, w]);
    arc(w - rc, L - rc, 0, Math.PI / 2);
    arc(-w + rc, L - rc, Math.PI / 2, Math.PI);
    const c = Math.cos((k * Math.PI) / 2);
    const sn = Math.sin((k * Math.PI) / 2);
    for (let i = start; i < pts.length; i++) {
      const [x, y] = pts[i];
      pts[i] = [x * c - y * sn, x * sn + y * c];
    }
  }
  s.moveTo(pts[0][0], pts[0][1]);
  for (const [x, y] of pts.slice(1)) s.lineTo(x, y);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: h - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 4, curveSegments: 6 });
  g.rotateX(-Math.PI / 2); // shape +Y → -Z (up arm points toward the hinge)
  g.translate(0, bevel, 0);
  return finish(g, 1 / len);
}

/** Round push button: slightly domed top, filleted edge, straight skirt. Axis Y, base at y=0, top at y=h. UVs planar over the diameter. */
export function buttonGeometry(r: number, h: number, dome = 0.025, fillet = 0.06) {
  const pts: THREE.Vector2[] = [];
  const top = h - dome;
  const n = 8;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    pts.push(new THREE.Vector2((r - fillet) * t, h - dome * t * t));
  }
  for (let i = 1; i <= 6; i++) {
    const a = (i / 6) * (Math.PI / 2);
    pts.push(new THREE.Vector2(r - fillet + Math.sin(a) * fillet, top - fillet + Math.cos(a) * fillet));
  }
  pts.push(new THREE.Vector2(r, 0));
  pts.reverse(); // bottom → top so the lathe faces outward
  const g = new THREE.LatheGeometry(pts, 36);
  const p = g.attributes.position;
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / (2 * r) + 0.5, -p.getZ(i) / (2 * r) + 0.5);
  return g;
}

/** Lathe a profile into a cylinder lying along X (rounded caps when `round` > 0). */
export function barrelGeometry(radius: number, length: number, roundL: number, roundR: number) {
  const pts: THREE.Vector2[] = [];
  const half = length / 2;
  // Profile in (radius, axial) — LatheGeometry revolves around Y; rotated to X afterwards.
  const cap = (y0: number, dir: 1 | -1, rr: number) => {
    const out: THREE.Vector2[] = [];
    if (rr <= 0) {
      out.push(new THREE.Vector2(0.0001, y0), new THREE.Vector2(radius, y0));
      return out;
    }
    out.push(new THREE.Vector2(0.0001, y0));
    out.push(new THREE.Vector2(radius - rr, y0));
    for (let i = 1; i <= 6; i++) {
      const a = (i / 6) * (Math.PI / 2);
      out.push(new THREE.Vector2(radius - rr + Math.sin(a) * rr, y0 - dir * (rr - Math.cos(a) * rr)));
    }
    return out;
  };
  pts.push(...cap(-half, -1, roundL));
  pts.push(...cap(half, 1, roundR).reverse());
  const g = new THREE.LatheGeometry(pts, 40);
  g.rotateZ(-Math.PI / 2);
  return g;
}

// ---------------------------------------------------------------------------
// Procedural textures

let noiseTex: THREE.DataTexture | null = null;
/** Tileable fractal value noise (very low contrast) used as a roughness map: faint, real-plastic unevenness. */
export function surfaceNoise() {
  if (noiseTex) return noiseTex;
  const N = 256;
  const data = new Uint8Array(N * N * 4);
  let seed = 1337;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const octave = (cells: number) => {
    const grid = Array.from({ length: cells * cells }, rnd);
    const at = (x: number, y: number) => grid[((y + cells) % cells) * cells + ((x + cells) % cells)];
    return (u: number, v: number) => {
      const x = u * cells;
      const y = v * cells;
      const xi = Math.floor(x);
      const yi = Math.floor(y);
      const fx = x - xi;
      const fy = y - yi;
      const sx = fx * fx * (3 - 2 * fx);
      const sy = fy * fy * (3 - 2 * fy);
      const a = at(xi, yi) + (at(xi + 1, yi) - at(xi, yi)) * sx;
      const b = at(xi, yi + 1) + (at(xi + 1, yi + 1) - at(xi, yi + 1)) * sx;
      return a + (b - a) * sy;
    };
  };
  const octs = [octave(4), octave(11), octave(32), octave(128)];
  const weights = [0.45, 0.25, 0.18, 0.12];
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      let v = 0;
      for (let o = 0; o < octs.length; o++) v += octs[o](x / N, y / N) * weights[o];
      const byte = Math.round(255 * (0.82 + 0.18 * v));
      const i = (y * N + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = byte;
      data[i + 3] = 255;
    }
  noiseTex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  noiseTex.wrapS = noiseTex.wrapT = THREE.RepeatWrapping;
  noiseTex.magFilter = THREE.LinearFilter;
  noiseTex.minFilter = THREE.LinearMipmapLinearFilter;
  noiseTex.generateMipmaps = true;
  noiseTex.needsUpdate = true;
  return noiseTex;
}

export function canvasTexture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function luminance(hex: string) {
  const c = new THREE.Color(hex);
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
}

/** Face-button cap texture: base colour with a softly engraved letter. */
export function letterTexture(letter: string, color: string) {
  const light = luminance(color) > 0.35;
  return canvasTexture(128, 128, (g) => {
    g.fillStyle = color;
    g.fillRect(0, 0, 128, 128);
    g.font = "600 58px ui-rounded, 'SF Pro Rounded', 'Arial Rounded MT Bold', system-ui, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = light ? "rgba(255,255,255,0.55)" : "rgba(0,0,0,0.55)";
    g.fillText(letter, 64, 67);
    g.fillStyle = light ? "rgba(0,0,0,0.42)" : "rgba(255,255,255,0.42)";
    g.fillText(letter, 64, 64);
  });
}

/** Radial glow sprite texture (LEDs). */
export function glowTexture() {
  return canvasTexture(64, 64, (g) => {
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, "rgba(255,255,255,1)");
    gr.addColorStop(0.25, "rgba(255,255,255,0.45)");
    gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
  });
}
