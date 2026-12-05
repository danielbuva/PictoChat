import * as THREE from "three";
import { shoulderProfiles } from "./models/dimensions";
import { mergeGeometries, mergeVertices as threeMergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/** All geometry here is procedural (original), built from simple profiles. */

export function indexedMesh(positions: number[], indices: number[], uv?: number[], normals?: number[]) {
  const mesh = new THREE.BufferGeometry();
  mesh.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  if (uv) mesh.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  mesh.setIndex(indices);
  if (normals) mesh.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  else mesh.computeVertexNormals();
  return mesh;
}

/** Consolidate the opaque material ranges of one rigid, indexed part. */
export function batchMaterialGroups(geometry: THREE.BufferGeometry) {
  const index = geometry.getIndex();
  if (!index || geometry.groups.length < 2 || geometry.drawRange.start !== 0 || geometry.drawRange.count !== Infinity) return geometry;

  const batches = new Map<number, typeof geometry.groups>();
  let covered = 0;
  for (const group of geometry.groups) {
    // A partial or overlapping range is not an ordinary material partition.
    if (group.start !== covered) return geometry;
    covered += group.count;
    if (group.count === 0) continue;
    const material = group.materialIndex ?? 0;
    const batch = batches.get(material);
    if (batch) batch.push(group);
    else batches.set(material, [group]);
  }
  if (covered !== index.count || batches.size === geometry.groups.length) return geometry;

  const sorted = index.clone();
  let next = 0;
  geometry.clearGroups();
  for (const [material, batch] of batches) {
    const start = next;
    for (const group of batch) {
      sorted.array.set(index.array.subarray(group.start, group.start + group.count), next);
      next += group.count;
    }
    geometry.addGroup(start, next - start, material);
  }
  geometry.setIndex(sorted);
  return geometry;
}

/** Join opaque meshes already expressed in the same local coordinate system. */
export function mergeRigidGeometry(parts: THREE.BufferGeometry[]) {
  const merged = mergeGeometries(parts);
  if (!merged) throw new Error("Rigid geometry parts have incompatible attributes");
  let offset = 0;
  for (const geometry of parts) {
    for (const { start, count, materialIndex } of geometry.groups) {
      merged.addGroup(offset + start, count, materialIndex);
    }
    offset += geometry.getIndex()?.count ?? geometry.attributes.position.count;
    geometry.dispose();
  }
  return batchMaterialGroups(merged);
}

/** Rounded rectangle centred at 0 with separate radii for the -Y ("rear") and +Y ("front") corners. */
export function roundedRectShape(w: number, h: number, rRear: number, rFront = rRear, [centreX, centreY]: [number, number] = [0, 0]) {
  const s = new THREE.Shape();
  const x0 = centreX - w / 2;
  const y0 = centreY - h / 2;
  const x1 = centreX + w / 2;
  const y1 = centreY + h / 2;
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

/**
 * Drop-in replacement for three's `mergeVertices`, producing byte-identical output
 * (same vertex order, values, index and groups) several times faster: vertices are
 * keyed on the same truncated integers, but hashed numerically instead of as strings.
 */
export function mergeVertices(geometry: THREE.BufferGeometry, tolerance = 1e-4): THREE.BufferGeometry {
  const names = Object.keys(geometry.attributes);
  const attrs = names.map((name) => geometry.attributes[name]);
  if (Object.keys(geometry.morphAttributes).length
    || attrs.some((a) => (a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute || a.normalized)) {
    return threeMergeVertices(geometry, tolerance);
  }
  // Same arithmetic as three, so the truncated keys match exactly.
  tolerance = Math.max(tolerance, Number.EPSILON);
  const halfTolerance = tolerance * 0.5;
  const exponent = Math.log10(1 / tolerance);
  const hashMultiplier = Math.pow(10, exponent);
  const hashAdditive = halfTolerance * hashMultiplier;
  const sources = attrs.map((a) => (a as THREE.BufferAttribute).array);
  const sizes = attrs.map((a) => a.itemSize);
  const width = sizes.reduce((sum, n) => sum + n, 0);
  const indices = geometry.getIndex();
  const vertexCount = indices ? indices.count : attrs[0].count;
  const outputs = attrs.map((a, j) => new (sources[j].constructor as new (n: number) => THREE.TypedArray)(a.count * a.itemSize));
  const keys = new Int32Array(Math.max(1, attrs[0].count) * width);
  const key = new Int32Array(width);
  const buckets = new Map<number, number | number[]>();
  const newIndices: number[] = new Array(vertexCount);
  let next = 0;
  for (let i = 0; i < vertexCount; i++) {
    const index = indices ? indices.getX(i) : i;
    let hash = 0;
    let w = 0;
    for (let j = 0; j < sources.length; j++) {
      const src = sources[j];
      const size = sizes[j];
      for (let k = 0; k < size; k++) {
        const v = ~~(src[index * size + k] * hashMultiplier + hashAdditive);
        key[w++] = v;
        hash = Math.imul(hash ^ v, 0x9e3779b1) + 0x7f4a7c15 | 0;
      }
    }
    const bucket = buckets.get(hash);
    let found = -1;
    if (bucket !== undefined) {
      const list = typeof bucket === "number" ? [bucket] : bucket;
      for (const candidate of list) {
        let same = true;
        for (let k = 0, base = candidate * width; k < width; k++) if (keys[base + k] !== key[k]) { same = false; break; }
        if (same) { found = candidate; break; }
      }
    }
    if (found >= 0) { newIndices[i] = found; continue; }
    keys.set(key, next * width);
    for (let j = 0; j < sources.length; j++) {
      const size = sizes[j];
      for (let k = 0; k < size; k++) outputs[j][next * size + k] = sources[j][index * size + k];
    }
    if (bucket === undefined) buckets.set(hash, next);
    else if (typeof bucket === "number") buckets.set(hash, [bucket, next]);
    else bucket.push(next);
    newIndices[i] = next++;
  }
  // Same result fields as geometry.clone(), without cloning the unmerged attributes first.
  const result = new THREE.BufferGeometry();
  result.name = geometry.name;
  for (const group of geometry.groups) result.addGroup(group.start, group.count, group.materialIndex);
  result.morphTargetsRelative = geometry.morphTargetsRelative;
  if (geometry.boundingBox) result.boundingBox = geometry.boundingBox.clone();
  if (geometry.boundingSphere) result.boundingSphere = geometry.boundingSphere.clone();
  result.drawRange.start = geometry.drawRange.start;
  result.drawRange.count = geometry.drawRange.count;
  result.userData = JSON.parse(JSON.stringify(geometry.userData));
  names.forEach((name, j) => {
    const a = attrs[j];
    result.setAttribute(name, new (a.constructor as typeof THREE.BufferAttribute)(outputs[j].slice(0, next * a.itemSize), a.itemSize, a.normalized));
  });
  result.setIndex(newIndices);
  return result;
}

/** Smooth an extrusion (merge seams, recompute normals) and give it planar XZ UVs in `uvScale` per cm. */
function finish(g: THREE.BufferGeometry, uvScale: number, preserveNormals = false) {
  if (!preserveNormals) g.deleteAttribute("normal");
  g.deleteAttribute("uv");
  const m = mergeVertices(g, 1e-4);
  g.dispose();
  if (!preserveNormals) m.computeVertexNormals();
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

/** Outline of a cross with rounded arm ends. */
export function roundedCrossShape(len: number, arm: number, rc: number, insideRadius = 0) {
  const L = len / 2;
  const w = arm / 2;
  const s = new THREE.Shape();
  const pts: [number, number][] = [];
  // One arm (pointing +Y), then rotate it four times.
  const arc = (cx: number, cy: number, a0: number, a1: number, radius = rc) => {
    for (let i = 0; i <= 5; i++) {
      const a = a0 + ((a1 - a0) * i) / 5;
      pts.push([cx + Math.cos(a) * radius, cy + Math.sin(a) * radius]);
    }
  };
  for (let k = 0; k < 4; k++) {
    const start = pts.length;
    if (insideRadius > 0) {
      arc(w + insideRadius, w + insideRadius, -Math.PI / 2, -Math.PI, insideRadius);
    } else {
      pts.push([w, w]);
    }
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
  return s;
}

/** D-pad cross with rounded arm ends and softly bevelled edges; lies in XZ, top at y = h. */
export function crossGeometry(len: number, arm: number, h: number) {
  const bevel = 0.05;
  const s = roundedCrossShape(len - 2 * bevel, arm - 2 * bevel, 0.07);
  const g = new THREE.ExtrudeGeometry(s, { depth: h - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 4, curveSegments: 6 });
  g.rotateX(-Math.PI / 2); // shape +Y → -Z (up arm points toward the hinge)
  g.translate(0, bevel, 0);
  return finish(g, 1 / len);
}

/** Beveled control cap with planar UVs. The base is at y = 0. */
export function moldedCap(shape: THREE.Shape, width: number, depth: number, height: number, bevel: number) {
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: height - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel,
    bevelSegments: 5, curveSegments: 10,
  });
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, bevel, 0);
  const cap = finish(geometry, 1 / width);
  const uv = cap.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setY(i, -cap.attributes.position.getZ(i) / depth + 0.5);
  return cap;
}

/** Round push button: slightly domed top, filleted edge, straight skirt. Axis Y, base at y=0, top at y=h. UVs planar over the diameter. */
export function buttonGeometry(
  r: number, h: number, dome = 0.025, fillet = 0.06,
  shoulder?: { height: number; inset: number; bevel: number; taper?: number },
) {
  const pts: THREE.Vector2[] = [];
  const top = h - dome;
  const faceRadius = r - (shoulder?.taper ?? 0);
  const n = 8;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    pts.push(new THREE.Vector2((faceRadius - fillet) * t, h - dome * t * t));
  }
  for (let i = 1; i <= 6; i++) {
    const a = (i / 6) * (Math.PI / 2);
    pts.push(new THREE.Vector2(faceRadius - fillet + Math.sin(a) * fillet, top - fillet + Math.cos(a) * fillet));
  }
  if (shoulder) {
    const { height, inset, bevel } = shoulder;
    pts.push(new THREE.Vector2(r, height + bevel), new THREE.Vector2(r - inset, height));
  }
  pts.push(new THREE.Vector2(r - (shoulder?.inset ?? 0), 0));
  pts.reverse(); // bottom → top so the lathe faces outward
  const g = new THREE.LatheGeometry(pts, 36);
  const p = g.attributes.position;
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / (2 * r) + 0.5, -p.getZ(i) / (2 * r) + 0.5);
  return g;
}

/** Lathe a profile into a cylinder lying along X (rounded caps when `round` > 0). */
export function barrelGeometry(radius: number, length: number, roundL: number, roundR: number, middle: THREE.Vector2[] = [], segments = 40, capSegments = 6, maxRadialRound = Infinity) {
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
    const radialRound = Math.min(rr, maxRadialRound);
    out.push(new THREE.Vector2(radius - radialRound, y0));
    for (let i = 1; i <= capSegments; i++) {
      const a = (i / capSegments) * (Math.PI / 2);
      out.push(new THREE.Vector2(radius - radialRound + Math.sin(a) * radialRound, y0 - dir * (rr - Math.cos(a) * rr)));
    }
    return out;
  };
  pts.push(...cap(-half, -1, roundL));
  pts.push(...middle);
  pts.push(...cap(half, 1, roundR).reverse());
  const g = new THREE.LatheGeometry(pts, segments);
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
export function letterTexture(letter: string, color: string, soft = false, blur = 0) {
  const light = luminance(color) > 0.35;
  return canvasTexture(128, 128, (g) => {
    g.fillStyle = color;
    g.fillRect(0, 0, 128, 128);
    if (blur > 0) g.filter = `blur(${blur}px)`;
    g.font = `${soft ? 500 : 600} 58px ui-rounded, 'SF Pro Rounded', 'Arial Rounded MT Bold', system-ui, sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = light ? `rgba(255,255,255,${soft ? 0.35 : 0.55})` : `rgba(0,0,0,${soft ? 0.35 : 0.55})`;
    g.fillText(letter, 64, soft ? 65.5 : 67);
    g.fillStyle = light ? `rgba(0,0,0,${soft ? 0.32 : 0.42})` : `rgba(255,255,255,${soft ? 0.32 : 0.42})`;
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

interface FrontNotch {
  width: number;
  depth: number;
  corner: number;
  cornerSegments?: number;
  /** Extra clearance per side and into the top face, blended across its roll. */
  topFlare?: [number, number];
}

/** Points around a rounded rectangle in XZ (front = +Z), counter-clockwise seen from +Y. */
function ringPoints(w: number, d: number, rRear: number, rFront: number, n: number, straight: number, frontNotch?: FrontNotch, depthRadii?: [number, number], rearEndRelief?: ProfiledSlabOptions["rearEndRelief"]): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  const rr = Math.max(0.001, Math.min(rRear, w / 2, d / 2));
  const rf = Math.max(0.001, Math.min(rFront, w / 2, d / 2));
  const [rearZ, frontZ] = depthRadii ?? [rr, rf];
  const rearEdge = -d / 2 + (rearEndRelief?.depth ?? 0);
  const corners: Array<[number, number, number, number, number]> = [
    [w / 2 - rr, rearEdge + rearZ, rr, rearZ, -Math.PI / 2], // rear right
    [w / 2 - rf, d / 2 - frontZ, rf, frontZ, 0], // front right
    [-w / 2 + rf, d / 2 - frontZ, rf, frontZ, Math.PI / 2], // front left
    [-w / 2 + rr, rearEdge + rearZ, rr, rearZ, Math.PI], // rear left
  ];
  for (let corner = 0; corner < corners.length; corner++) {
    const [cx, cz, rx, rz, a0] = corners[corner];
    for (let i = 0; i <= n; i++) {
      const a = a0 + (i / n) * (Math.PI / 2);
      out.push([cx + Math.cos(a) * rx, cz + Math.sin(a) * rz]);
    }
    if (corner === 1 && frontNotch) {
      const { width, depth, corner: c, cornerSegments = 1 } = frontNotch;
      const x = width / 2;
      const z = d / 2;
      const notchCorners = [
        [x + c, z - c, Math.PI / 2, Math.PI],
        [x - c, z - depth + c, 0, -Math.PI / 2],
        [-x + c, z - depth + c, -Math.PI / 2, -Math.PI],
        [-x - c, z - c, 0, Math.PI / 2],
      ];
      for (const [cx, cz, from, to] of notchCorners) {
        for (let i = 0; i <= cornerSegments; i++) {
          const angle = THREE.MathUtils.lerp(from, to, i / cornerSegments);
          out.push([cx + Math.cos(angle) * c, cz + Math.sin(angle) * c]);
        }
      }
      continue;
    }
    if (corner === 3 && rearEndRelief) {
      const x = rearEndRelief.startX;
      const jointZ = -d / 2 + (rearEndRelief.jointDepth ?? rearEndRelief.depth);
      out.push([-x - 0.012, jointZ], [-x, -d / 2], [x, -d / 2], [x + 0.012, jointZ]);
      continue;
    }
    const [x, z] = out[out.length - 1];
    const [nextX, nextZ, nextRX, nextRZ, nextAngle] = corners[(corner + 1) % corners.length];
    for (let i = 1; i < straight; i++) {
      out.push([
        THREE.MathUtils.lerp(x, nextX + Math.cos(nextAngle) * nextRX, i / straight),
        THREE.MathUtils.lerp(z, nextZ + Math.sin(nextAngle) * nextRZ, i / straight),
      ]);
    }
  }
  return out;
}

/** Rounded XZ contour with matching vertices across inset rings. */
export function roundedRectContour(w: number, d: number, radius: number, frontRadius = radius, straightSegments = 1) {
  return ringPoints(w, d, radius, frontRadius, 8, straightSegments).map(([x, z]) => new THREE.Vector2(x, z));
}

/** Keep the outermost sections while reducing subdivision of the preview body. */
export function bodyCutSamples(sections: number[], preview = false) {
  return preview ? sections.filter((_, i) => i % 3 === 0 || i === sections.length - 1) : sections;
}

export interface ProfiledSlabOptions {
  /** Width (X), depth (Z), thickness (Y); centred on the origin. */
  w: number;
  d: number;
  t: number;
  /** The build-only body preview uses fewer samples of the same surface. */
  preview?: boolean;
  /** Plan corner radii: rear (-Z) and front (+Z). */
  rRear: number;
  rFront: number;
  /** Optional fore-aft radius for elliptical rear corners, measured at the sidewall. */
  rearCornerDepth?: number;
  /** Inset per side at a given slab-local Z, e.g. for shoulder-button clearance. */
  sideRelief?: (z: number, x: number) => number;
  /** Elliptical front corner at the joint, broadening across X toward the top face. */
  frontCorner?: { depth: number; topWidth: number };
  /** Shorten the two tips of the rear edge to clear hinge end caps. */
  rearEndRelief?: { startX: number; depth: number; jointDepth?: number };
  /** Edge roundings at the bottom and top faces (0 = a crisp edge). */
  bevelBottom: number;
  bevelTop: number;
  /** Subdivisions along the straight parts of the outline. */
  straightSegments?: number;
  /** Vertical subdivisions along sidewalls without a front opening. */
  sidewallSegments?: number;
  /** Sidewall draft in X and at each Z end, from the lower joint to the start of the top roll. */
  wallDraft?: [side: number, rear: number, front: number];
  /** Horizontal reach of the top roll in X and rear Z, with an optional separate front Z. */
  topRoll?: [x: number, rear: number, front?: number];
  /** Optional cross-section from wall to face, as fractions of roll reach and rise. */
  topRollProfile?: ReadonlyArray<readonly [inset: number, rise: number]>;
  /** Keep the corner tangent points aligned through a top roll with unequal X and Z reach. */
  ellipticalRollCorners?: boolean;
  /** Horizontal reach of the bottom roll, in the same order as topRoll. */
  bottomRoll?: [x: number, rear: number, front?: number];
  /** Top roll exponent. Values between 1 and 2 straighten the slope between its rounded ends. */
  topRollExponent?: number;
  /** Optional material index for the rounded strip between the top and sidewall. */
  topRollMaterialIndex?: number;
  /** Material for each perimeter strip, sampled at its local mid-height. */
  wallBandMaterial?: (y: number) => number;
  /** Recesses in a flat top, in slab-local XZ coordinates. Material 0 is the shell. */
  topRecesses?: FaceRecess[];
  /** Omit the buried cap where the deck closes the slab. */
  openTop?: boolean;
  /** Omit the underside where a separate molding closes the slab. */
  openBottom?: boolean;
  /** Optional material index for the underside, up to its perimeter bevel. */
  bottomFaceMaterialIndex?: number;
  /** Openings in the flat underside of a slab, in local XZ coordinates. */
  bottomOpenings?: THREE.Vector2[][];
  /** Optional material index for the flat top around its recesses. */
  topFaceMaterialIndex?: number;
  /** Sample a height profile across the shell. Sections ascend along the chosen local axis. */
  depthProfile?: {
    axis?: "x" | "z";
    sections: number[];
    /** Additional cuts perpendicular to the main sections for compound curves. */
    crossSections?: number[];
    height: (y: number, z: number, x: number) => number;
    preserveNormals?: boolean;
    /** Preserve the crease between a planar pocket floor and its bevel during deformation. */
    planarPocketNormals?: boolean;
  };
  /** Opening wholly inside the flat +Z wall, in slab-local XY coordinates. */
  frontOpening?: THREE.Path;
  /** Centred clearance through the +Z edge, measured from the outer sidewall. */
  frontNotch?: FrontNotch;
  /**
   * Optional surface shape: extra height at (u, v) ∈ [-1, 1]² (u = x across the width,
   * v = z from rear to front), added to the top face (positive = up) and the bottom face
   * (positive = down, away from the slab). Zero at the edges keeps the rim where it is.
   */
  top?: (u: number, v: number) => number;
  bottom?: (u: number, v: number) => number;
  /** Bend the whole slab to sit on another face, including its walls and rim. */
  offset?: FaceHeight;
  uvScale?: number;
}

export interface FaceRecess {
  /** Matching counterclockwise XZ contours, starting at the surrounding face and stepping inward. */
  rings: {
    outline: THREE.Vector2[];
    drop: number;
    /** Material for the strip from the preceding contour to this one. */
    materialIndex?: number;
  }[];
  floorMaterial?: number;
  /** Leave the last contour open for a through bore in an open-backed molding. */
  openFloor?: boolean;
  recesses?: FaceRecess[];
}

/**
 * A slab whose top and bottom edges are rounded independently, and whose faces can be
 * domed or dished. Two of these stacked with a crisp meeting edge read as one closed
 * body with a parting line, not two pillows.
 */
export function profiledSlab(o: ProfiledSlabOptions) {
  const n = o.preview ? 5 : 10; // samples per plan corner
  const steps = o.preview ? 3 : 6; // samples per edge rounding
  const rings = o.preview ? 6 : 20; // concentric rings in each curved face
  const fullStraight = o.straightSegments ?? (o.top || o.bottom || o.offset ? 20 : 1);
  const straight = o.preview ? Math.ceil(fullStraight / 3) : fullStraight;
  const { w, d, t } = o;
  // Edge profile from bottom to top.
  type ProfilePoint = [xInset: number, rearInset: number, y: number, frontInset: number, roll: number];
  const profile: ProfilePoint[] = [];
  const round = (b: number, bottom: boolean): ProfilePoint[] => {
    if (b <= 0.0005) return [[0, 0, bottom ? -t / 2 : t / 2, 0, 0]];
    const pts: ProfilePoint[] = [];
    const [reachX, reachRear, reachFront = reachRear] = (bottom ? o.bottomRoll : o.topRoll) ?? [b, b];
    if (!bottom && o.topRollProfile) {
      return o.topRollProfile.map(([inset, rise]) =>
        [inset * reachX, inset * reachRear, t / 2 - b * (1 - rise), inset * reachFront, inset]);
    }
    const exponent = o.topRollExponent ?? 1;
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * (Math.PI / 2);
      const inset = bottom ? 1 - Math.sin(a) : 1 - Math.cos(a) ** exponent;
      const y = bottom ? -t / 2 + b * (1 - Math.cos(a)) : t / 2 - b + b * Math.sin(a) ** exponent;
      pts.push([inset * reachX, inset * reachRear, y, inset * reachFront, bottom ? 0 : inset]);
    }
    return pts;
  };
  const bottomEdge = round(o.bevelBottom, true);
  const topEdge = round(o.bevelTop, false);
  profile.push(...bottomEdge);
  const fullSidewall = o.sidewallSegments ?? 1;
  const sidewallSegments = o.frontOpening ? 1 : o.preview ? Math.ceil(fullSidewall / 3) : fullSidewall;
  const lowerY = bottomEdge[bottomEdge.length - 1][2];
  const upperY = topEdge[0][2];
  for (let i = 1; i < sidewallSegments; i++) {
    profile.push([0, 0, THREE.MathUtils.lerp(lowerY, upperY, i / sidewallSegments), 0, 0]);
  }
  profile.push(...topEdge);

  const positions: number[] = [];
  const index: number[] = [];
  const materialGroups: { start: number; count: number; materialIndex: number }[] = [];
  const outlineAt = ([x, rear, y, front, roll]: ProfilePoint) => {
    if (o.wallDraft) {
      const fraction = THREE.MathUtils.clamp((y - lowerY) / Math.max(upperY - lowerY, 1e-6), 0, 1);
      x += o.wallDraft[0] * fraction;
      rear += o.wallDraft[1] * fraction;
      front += o.wallDraft[2] * fraction;
    }
    const [flareX, flareZ] = o.frontNotch?.topFlare ?? [0, 0];
    const notch = o.frontNotch && {
      ...o.frontNotch,
      width: o.frontNotch.width + 2 * flareX * roll,
      depth: o.frontNotch.depth - front + flareZ * roll,
    };
    // An outward-drafted end keeps its original plan radius as it moves back.
    let rearRadius = o.rRear - Math.min(x, o.wallDraft ? Math.max(0, rear) : rear);
    let frontRadius = o.rFront - Math.min(x, o.wallDraft ? Math.max(0, front) : front);
    let depthRadii: [number, number] | undefined;
    if (roll && o.ellipticalRollCorners && o.topRoll) {
      const [sideReach, rearReach, frontReach = rearReach] = o.topRoll;
      const [sideDraft, rearDraft, frontDraft] = o.wallDraft ?? [0, 0, 0];
      const rearAtWall = o.rRear - Math.min(sideDraft, Math.max(0, rearDraft));
      const frontAtWall = o.rFront - Math.min(sideDraft, Math.max(0, frontDraft));
      rearRadius = rearAtWall - sideReach * roll;
      frontRadius = frontAtWall - sideReach * roll;
      depthRadii = [Math.max(0.001, rearAtWall - rearReach * roll), Math.max(0.001, frontAtWall - frontReach * roll)];
    }
    if (o.rearCornerDepth !== undefined) {
      const rearDepthRadius = o.rearCornerDepth - o.rRear + (depthRadii?.[0] ?? rearRadius);
      depthRadii = [Math.max(0.001, rearDepthRadius), depthRadii?.[1] ?? frontRadius];
    }
    if (o.frontCorner) {
      const frontDepthRadius = o.frontCorner.depth - o.rFront + (depthRadii?.[1] ?? frontRadius);
      depthRadii = [depthRadii?.[0] ?? rearRadius, Math.max(0.001, frontDepthRadius)];
      frontRadius += (o.frontCorner.topWidth - o.rFront) * (y / t + 0.5);
    }
    const points = ringPoints(w - 2 * x, d - (rear + front), rearRadius, frontRadius, n, straight, notch, depthRadii, o.rearEndRelief);
    const shift = (rear - front) / 2;
    if (o.sideRelief) {
      for (const p of points) p[0] *= 1 - 2 * o.sideRelief(p[1] + shift, p[0]) / w;
    }
    return shift ? points.map(([x, z]): [number, number] => [x, z + shift]) : points;
  };
  const outlines = profile.map(outlineAt);
  const perRing = outlines[0].length;
  const addRing = (pts: Array<[number, number]>, y: (x: number, z: number) => number) => {
    const start = positions.length / 3;
    for (const [x, z] of pts) positions.push(x, y(x, z) + (o.offset?.(x, z) ?? 0), z);
    return start;
  };
  const frontRight = 2 * n + straight;
  const frontLeft = frontRight + straight;
  const strip = (a: number, b: number, flip: boolean, count = perRing, cutFront = false) => {
    for (let j = 0; j < count; j++) {
      if (cutFront && j >= frontRight && j < frontLeft) continue;
      const j1 = (j + 1) % count;
      if (!flip) index.push(a + j, b + j, a + j1, a + j1, b + j, b + j1);
      else index.push(a + j, a + j1, b + j, a + j1, b + j1, b + j);
    }
  };
  // Side wall.
  const wall = profile.map(([, , y], i) => addRing(outlines[i], () => y));
  const topRollRing = profile.length - topEdge.length;
  let topRollStart = 0;
  for (let k = 0; k + 1 < wall.length; k++) {
    if (k === topRollRing) topRollStart = index.length;
    const opening = o.frontOpening;
    const cutFront = !!opening && profile[k][3] === 0 && profile[k + 1][3] === 0;
    const lower = wall[k];
    const upper = wall[k + 1];
    const stripStart = index.length;
    strip(lower, upper, false, perRing, cutFront);
    const material = o.wallBandMaterial?.((profile[k][2] + profile[k + 1][2]) / 2);
    if (material) {
      const previous = materialGroups[materialGroups.length - 1];
      if (previous?.materialIndex === material && previous.start + previous.count === stripStart) {
        previous.count += index.length - stripStart;
      } else {
        materialGroups.push({ start: stripStart, count: index.length - stripStart, materialIndex: material });
      }
    }
    if (!opening || !cutFront) continue;

    const edges: number[] = [];
    for (let j = frontRight; j <= frontLeft; j++) edges.push(lower + j);
    for (let j = frontLeft; j >= frontRight; j--) edges.push(upper + j);
    const contour = edges.map((i) => new THREE.Vector2(positions[i * 3], positions[i * 3 + 1]));
    const hole = opening.getPoints(10);
    if (hole[0].equals(hole[hole.length - 1])) hole.pop();
    for (const { x, y } of hole) {
      edges.push(positions.length / 3);
      positions.push(x, y, d / 2);
    }
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(contour, [hole])) {
      index.push(edges[a], edges[b], edges[c]);
    }
  }
  if (!o.wallBandMaterial && o.topRollMaterialIndex && o.bevelTop > 0.0005) {
    materialGroups.push({ start: topRollStart, count: index.length - topRollStart, materialIndex: o.topRollMaterialIndex });
  }
  const planarRanges: Array<[start: number, end: number]> = [];
  // Triangulate each flat region around its pockets, then connect the pocket walls to their floors.
  const pocketedFace = (outline: THREE.Vector2[], start: number, y: number, recesses: FaceRecess[], materialIndex = 0) => {
    const addContour = (points: THREE.Vector2[], height: number) => addRing(points.map(({ x, y: z }) => [x, z]), () => height);
    const holes = recesses.map(({ rings }) => rings[0].outline);
    const indices = outline.map((_, i) => start + i);
    const openings = holes.map((hole) => {
      const opening = addContour(hole, y);
      hole.forEach((_, i) => indices.push(opening + i));
      return opening;
    });
    const first = index.length;
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(outline, holes)) index.push(indices[a], indices[c], indices[b]);
    if (o.depthProfile?.planarPocketNormals) planarRanges.push([first, index.length]);
    if (materialIndex) materialGroups.push({ start: first, count: index.length - first, materialIndex });
    recesses.forEach(({ rings, floorMaterial, openFloor, recesses: nested = [] }, i) => {
      let previous = openings[i];
      for (const ring of rings.slice(1)) {
        const next = addContour(ring.outline, y - ring.drop);
        const start = index.length;
        strip(previous, next, false, ring.outline.length);
        if (ring.materialIndex) materialGroups.push({ start, count: index.length - start, materialIndex: ring.materialIndex });
        previous = next;
      }
      const floor = rings[rings.length - 1];
      if (!openFloor) pocketedFace(floor.outline, previous, y - floor.drop, nested, floorMaterial);
    });
  };
  // Faces: concentric rings shrinking toward the centre, displaced by the surface function.
  const face = (isTop: boolean) => {
    const ring = isTop ? profile.length - 1 : 0;
    const y0 = profile[ring][2];
    const outline = outlines[ring];
    if (isTop && o.topRecesses) {
      pocketedFace(outline.map(([x, z]) => new THREE.Vector2(x, z)), wall[wall.length - 1], y0, o.topRecesses, o.topFaceMaterialIndex);
      return;
    }
    const fn = isTop ? o.top : o.bottom;
    let prev = wall[ring];
    if (!isTop && o.bottomOpenings) {
      const points = outline.map(([x, z]) => new THREE.Vector2(x, z));
      const vertices = points.map((_, i) => prev + i);
      for (const hole of o.bottomOpenings) {
        const holeStart = addRing(hole.map(({ x, y }) => [x, y]), () => y0);
        hole.forEach((_, i) => vertices.push(holeStart + i));
      }
      for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(points, o.bottomOpenings)) {
        index.push(vertices[a], vertices[b], vertices[c]);
      }
      return;
    }
    if ((o.frontNotch || o.rearEndRelief) && !fn) {
      // A centre fan would cross the clearance on the concave edge.
      const points = outline.map(([x, z]) => new THREE.Vector2(x, z));
      for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(points, [])) {
        if (isTop) index.push(prev + a, prev + c, prev + b);
        else index.push(prev + a, prev + b, prev + c);
      }
      return;
    }
    const height = (x: number, z: number) => {
      const s = fn ? fn((2 * x) / w, (2 * z) / d) : 0;
      return isTop ? y0 + s : y0 - s;
    };
    for (let r = 1; (fn || o.offset) && r < rings; r++) {
      const k = 1 - r / rings;
      const cur = addRing(outline.map(([x, z]) => [x * k, z * k]), height);
      strip(prev, cur, !isTop);
      prev = cur;
    }
    const centre = positions.length / 3;
    positions.push(0, height(0, 0) + (o.offset?.(0, 0) ?? 0), 0);
    for (let j = 0; j < perRing; j++) {
      const next = prev + (j + 1) % perRing;
      if (isTop) index.push(prev + j, centre, next);
      else index.push(prev + j, next, centre);
    }
  };
  if (!o.openTop) face(true);
  if (!o.openBottom) {
    const start = index.length;
    face(false);
    if (o.bottomFaceMaterialIndex) materialGroups.push({ start, count: index.length - start, materialIndex: o.bottomFaceMaterialIndex });
  }
  const groups: typeof materialGroups = [];
  if (o.topRecesses || materialGroups.length) {
    let start = 0;
    for (const group of materialGroups) {
      groups.push({ start, count: group.start - start, materialIndex: 0 }, group);
      start = group.start + group.count;
    }
    groups.push({ start, count: index.length - start, materialIndex: 0 });
  }
  const g = new THREE.BufferGeometry();
  for (const group of groups) g.addGroup(group.start, group.count, group.materialIndex);
  if (o.depthProfile) {
    const { height, preserveNormals } = o.depthProfile;
    const sections = bodyCutSamples(o.depthProfile.sections, o.preview);
    let vertices = positions;
    let triangles: ArrayLike<number> = index;
    let normals: number[] | undefined;
    if (preserveNormals) {
      const undeformed = new THREE.BufferGeometry();
      undeformed.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      undeformed.setIndex(index);
      const smooth = finish(undeformed, o.uvScale ?? 0.09);
      vertices = Array.from(smooth.attributes.position.array);
      triangles = smooth.getIndex()!.array;
      normals = Array.from(smooth.attributes.normal.array);
      // Give pocket floors their own normals at the join with a bevel.
      // The profile's derivative below then bends those normals with the floor.
      if (planarRanges.length) {
        const splitIndex = Array.from(triangles);
        const floorVertices = new Map<number, number>();
        for (const [start, end] of planarRanges) {
          for (let i = start; i < end; i++) {
            const source = triangles[i];
            let vertex = floorVertices.get(source);
            if (vertex === undefined) {
              vertex = vertices.length / 3;
              vertices.push(vertices[3 * source], vertices[3 * source + 1], vertices[3 * source + 2]);
              normals.push(0, 1, 0);
              floorVertices.set(source, vertex);
            }
            splitIndex[i] = vertex;
          }
        }
        triangles = splitIndex;
      }
      smooth.dispose();
    }
    const sectionAxis = o.depthProfile.axis === "x" ? 0 : 2;
    const sliced: number[] = [];
    const slice = (polygon: number[], sectionAxis: number, section: number, near: number[], far: number[]) => {
      let previous = polygon[polygon.length - 1];
      for (const current of polygon) {
        const a = vertices[previous * 3 + sectionAxis];
        const b = vertices[current * 3 + sectionAxis];
        if ((a < section && b > section) || (a > section && b < section)) {
          const t = (section - a) / (b - a);
          const vertex = vertices.length / 3;
          vertices.push(
            sectionAxis === 0 ? section : THREE.MathUtils.lerp(vertices[previous * 3], vertices[current * 3], t),
            THREE.MathUtils.lerp(vertices[previous * 3 + 1], vertices[current * 3 + 1], t),
            sectionAxis === 2 ? section : THREE.MathUtils.lerp(vertices[previous * 3 + 2], vertices[current * 3 + 2], t),
          );
          if (normals) {
            for (let axis = 0; axis < 3; axis++) {
              normals.push(THREE.MathUtils.lerp(normals[previous * 3 + axis], normals[current * 3 + axis], t));
            }
          }
          near.push(vertex);
          far.push(vertex);
        }
        if (b <= section) near.push(current);
        if (b >= section) far.push(current);
        previous = current;
      }
    };
    const triangulate = (polygon: number[]) => {
      for (let i = 1; i + 1 < polygon.length; i++) sliced.push(polygon[0], polygon[i], polygon[i + 1]);
    };
    // Cut the other axis as well for moldings with compound curvature.
    const partition = (polygon: number[], axis: number, cuts: number[], emit: (piece: number[]) => void) => {
      for (const section of cuts) {
        let min = Infinity;
        let max = -Infinity;
        for (const vertex of polygon) {
          const depth = vertices[vertex * 3 + axis];
          if (depth < min) min = depth;
          if (depth > max) max = depth;
        }
        if (min >= section) continue;
        if (max <= section) break;
        const near: number[] = [];
        const far: number[] = [];
        slice(polygon, axis, section, near, far);
        emit(near);
        polygon = far;
      }
      emit(polygon);
    };
    const crossSections = o.depthProfile.crossSections && bodyCutSamples(o.depthProfile.crossSections, o.preview);
    const crossAxis = sectionAxis === 0 ? 2 : 0;
    const emit = crossSections
      ? (polygon: number[]) => partition(polygon, crossAxis, crossSections, triangulate)
      : triangulate;
    for (const group of g.groups.length ? g.groups : [{ start: 0, count: index.length }]) {
      const { start, count } = group;
      group.start = sliced.length;
      for (let i = start; i < start + count; i += 3) {
        partition([triangles[i], triangles[i + 1], triangles[i + 2]], sectionAxis, sections, emit);
      }
      group.count = sliced.length - group.start;
    }
    const normal = new THREE.Vector3();
    const delta = 1e-4;
    for (let i = 0; i < vertices.length; i += 3) {
      const [x, y, z] = [vertices[i], vertices[i + 1], vertices[i + 2]];
      if (normals) {
        // Transform the smooth shell normals with the height profile so the
        // narrow triangles at the lip retain the surrounding highlight.
        const dx = (height(y, z, x + delta) - height(y, z, x - delta)) / (2 * delta);
        const dy = (height(y + delta, z, x) - height(y - delta, z, x)) / (2 * delta);
        const dz = (height(y, z + delta, x) - height(y, z - delta, x)) / (2 * delta);
        const ny = normals[i + 1] / dy;
        normal.set(normals[i] - ny * dx, ny, normals[i + 2] - ny * dz).normalize().toArray(normals, i);
      }
      vertices[i + 1] = height(y, z, x);
    }
    if (normals) g.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
    g.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
    g.setIndex(sliced);
  } else {
    g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    g.setIndex(index);
  }
  return finish(g, o.uvScale ?? 0.09, o.depthProfile?.preserveNormals);
}

/** Height outward from the nominal face, with x and z measured in centimetres. */
export type FaceHeight = (x: number, z: number) => number;

/** Fit an XZ mesh to the face under its footprint, preserving its existing Y relief. */
export function conformToFace(geometry: THREE.BufferGeometry, height: FaceHeight, x = 0, z = 0) {
  const positions = geometry.attributes.position;
  for (let i = 0; i < positions.count; i++) {
    positions.setY(i, positions.getY(i) + height(x + positions.getX(i), z + positions.getZ(i)));
  }
  positions.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

export function faceDecal(w: number, d: number, height: FaceHeight, x: number, z: number) {
  const plane = new THREE.PlaneGeometry(w, d, Math.ceil(w / 0.23), Math.ceil(d / 0.23)).rotateX(-Math.PI / 2);
  return conformToFace(plane, height, x, z);
}

/** Front-facing walls and floor of an opening cut in a +Z wall. */
export function recessedOpening(path: THREE.Path, depth: number) {
  const rim = path.getPoints(10);
  if (rim[0].equals(rim[rim.length - 1])) rim.pop();
  if (THREE.ShapeUtils.isClockWise(rim)) rim.reverse();
  const vertices = [0, -depth, -depth].flatMap(z => rim.flatMap(({ x, y }) => [x, y, z]));
  const sides = rim.flatMap((_, i) => {
    const j = (i + 1) % rim.length;
    return [i, j, i + rim.length, j, j + rim.length, i + rim.length];
  });
  const floor = THREE.ShapeUtils.triangulateShape(rim, []).flat().map(i => i + rim.length * 2);
  return indexedMesh(vertices, [...sides, ...floor]);
}

export interface ReliefCapProfile {
  inner: number;
  outer: number;
  rear: number;
  front: number;
  bottom: number;
  top: number;
  outerRadius: number;
  innerRadius: number;
  bottomRoll: number;
  topRoll: number;
  rise?: number;
  fall?: number;
  glyph: [x: number, y: number, height: number];
}

// Original stroke outlines. The glyph is read from behind with the underside up.
function legend(id: "L" | "R", x: number, y: number, h: number) {
  const l = [[0, 0], [0.51, 0], [0.51, 0.14], [0.15, 0.14], [0.15, 1], [0, 1]];
  const r = [[0, 0], [0.14, 0], [0.14, 0.40], [0.26, 0.40], [0.47, 0], [0.64, 0],
    [0.40, 0.43], [0.52, 0.49], [0.60, 0.61], [0.60, 0.82], [0.53, 0.94], [0.40, 1], [0, 1]];
  const counter = [[0.14, 0.54], [0.14, 0.86], [0.37, 0.86], [0.45, 0.79], [0.45, 0.62], [0.37, 0.54]];
  const make = (outline: number[][]) => outline.map(([u, v]) => new THREE.Vector2(
    x + (u - (id === "L" ? 0.255 : 0.32)) * h * (id === "L" ? -1 : 1), y + (0.5 - v) * h,
  ));
  return [make(id === "L" ? l : r), ...(id === "R" ? [make(counter)] : [])];
}

// A closed loft. The flat rear wall includes the beveled relief in its own
// triangles so the legend has no coplanar decal or extra draw call.
function moldedCapWithRelief(p: ReliefCapProfile, id: "L" | "R") {
  const { inner, outer, rear, front } = p;
  const positions: number[] = [], indices: number[] = [], uvs: number[] = [];
  const vertex = (x: number, y: number, z: number) => {
    const i = positions.length / 3;
    positions.push(x, y, z);
    uvs.push(x * 0.09, (y + z) * 0.09);
    return i;
  };
  const roll = (radius: number, top: boolean) => {
    const count = 4;
    return Array.from({ length: count + 1 }, (_, i) => {
      const a = i / count * Math.PI / 2;
      return top
        ? [radius * (1 - Math.cos(a)), p.top - radius * (1 - Math.sin(a))]
        : [radius * (1 - Math.sin(a)), p.bottom + radius * (1 - Math.cos(a))];
    });
  };
  const sections = [...roll(p.bottomRoll, false), ...roll(p.topRoll, true)];
  const rows = sections.map(([inset, y]) => {
    const corners = [
      [outer, rear, p.outerRadius, -1],
      [outer, front, 0.095, 0],
      [inner, front, 0.110, 1],
      [inner, rear, p.innerRadius, 2],
    ];
    return corners.flatMap(([edgeX, edgeZ, r, quadrant]) => {
      // The small inboard radius tightens as the taller outboard roll turns in.
      const radius = Math.max(0.012, r - inset);
      const x = edgeX + (edgeX === outer ? -1 : 1) * (inset + radius);
      const z = edgeZ + (edgeZ === rear ? 1 : -1) * (inset + radius);
      const count = 6;
      return Array.from({ length: count + 1 }, (_, i) => {
        const a = (quadrant + i / count) * Math.PI / 2;
        const px = x + radius * Math.cos(a);
        const lift = (p.rise ?? 0) * THREE.MathUtils.smoothstep(px, outer - 1.05, outer);
        const fall = (p.fall ?? 0) * THREE.MathUtils.smoothstep(px, inner + 0.71, outer - 0.19);
        return vertex(px, y + THREE.MathUtils.lerp(lift, -fall, (y - p.bottom) / (p.top - p.bottom)), z + radius * Math.sin(a));
      });
    });
  });
  const strip = (lower: number[], upper: number[], close: boolean) => {
    for (let i = 0; i < lower.length - (close ? 0 : 1); i++) {
      const j = (i + 1) % lower.length;
      indices.push(lower[i], upper[i], lower[j], lower[j], upper[i], upper[j]);
    }
  };
  const face = (loop: number[], holes: number[][], axes: [number, number], flip = false) => {
    const points = (ids: number[]) => ids.map(i => new THREE.Vector2(positions[i * 3 + axes[0]], positions[i * 3 + axes[1]]));
    const vertices = [loop, ...holes].flat();
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(points(loop), holes.map(points))) {
      indices.push(vertices[a], vertices[flip ? c : b], vertices[flip ? b : c]);
    }
  };
  const bottomWall = 4;
  const topWall = bottomWall + 1;
  for (let i = 1; i < rows.length; i++) {
    strip(rows[i - 1], rows[i], i !== topWall);
  }
  face(rows[0], [], [0, 2]);
  face(rows[rows.length - 1], [], [0, 2], true);

  // Share the perimeter with the bevels. Duplicate the four corners for a
  // flat wall normal along the long face so it reads as a solid block.
  const rearWall = [rows[bottomWall][0], rows[bottomWall].at(-1)!, rows[topWall].at(-1)!, rows[topWall][0]]
    .map(i => vertex(positions[3 * i], positions[3 * i + 1], positions[3 * i + 2]));
  const letters = legend(id, ...p.glyph);
  const raised = letters.map((loop, i) => {
    if (THREE.ShapeUtils.isClockWise(loop) !== (i === 0)) loop.reverse();
    return [
      loop.map(({ x, y }) => vertex(x, y, rear)),
      loop.map((point, i) => {
        // Offset the contour along its inward bisector, keeping stroke width
        // on straight runs and leaving the R's counter open.
        const before = loop[(i + loop.length - 1) % loop.length];
        const after = loop[(i + 1) % loop.length];
        const incoming = point.clone().sub(before).normalize();
        const outgoing = after.clone().sub(point).normalize();
        const tangent = incoming.add(outgoing).normalize();
        return vertex(point.x + tangent.y * 0.005, point.y - tangent.x * 0.005, rear - 0.009);
      }),
    ];
  });
  face(rearWall, [raised[0][0]], [0, 1], true);
  if (raised[1]) face(raised[1][0], [], [0, 1], true);
  for (const [base, crest] of raised) strip(crest, base, true);
  face(raised[0][1], raised.slice(1).map(([, crest]) => crest), [0, 1], true);

  const side = id === "L" ? -1 : 1;
  for (let i = 0; i < positions.length; i += 3) positions[i] *= side;
  if (side < 0) indices.reverse();
  return indexedMesh(positions, indices, uvs);
}

export type ShoulderId = "L" | "R";

type ShoulderModel = keyof typeof shoulderProfiles;

export function shoulderMount(model: ShoulderModel, id: ShoulderId) {
  const side = id === "L" ? -1 : 1;
  const { inner, outer, front, travel } = shoulderProfiles[model];
  return {
    pivot: [side * (inner + 0.105), 0, front - 0.10] as [number, number, number],
    angle: -side * Math.asin(travel / (outer - inner - 0.105)),
  };
}

export const SHOULDER_IDS = ["L", "R"] as const;

export function shoulderCap(model: ShoulderModel, id: ShoulderId) {
  const { pivot: [x, , z] } = shoulderMount(model, id);
  return moldedCapWithRelief(shoulderProfiles[model], id).translate(-x, 0, -z);
}

// The shelf, inner wall and roof line the recess around the swept cap.
export function shoulderSeat(model: ShoulderModel, id: ShoulderId) {
  const profile: ReliefCapProfile & { travel: number } = shoulderProfiles[model];
  const { inner, outer, rear, front, bottom, top, travel } = profile;
  const back = front + travel + 0.036;
  // Leave enough room inside the rounded end of the cap to hide the two
  // edges of the liner, including from just below the rear silhouette.
  const outerInset = model === "phat" ? 0.26 : 0.12;
  const opening = rear + travel + outerInset;
  const shelf = model === "phat" ? opening : front - 0.024;
  const inboard = inner - 0.080;
  const roof = top + 0.012;
  // The original deck already overhangs the pocket in a curved roof.
  const crown = model === "phat" ? [[back + 0.07, top - 0.16], [back, top - 0.16]]
    : [[back + 0.07, roof + 0.018], [opening, roof + 0.018], [opening, roof], [back, roof]];
  const outline = [[shelf, bottom - 0.045], [back + 0.07, bottom - 0.045],
    ...crown, [back, bottom - 0.015], [shelf, bottom - 0.015]];
  const floor = new THREE.Shape(outline.map(([z, y]) => new THREE.Vector2(z, y)));
  const geometry = new THREE.ExtrudeGeometry(floor, { depth: outer - inboard - outerInset, bevelEnabled: false })
    .rotateY(-Math.PI / 2).translate(id === "L" ? -inboard : outer - outerInset, 0, 0);
  const points = geometry.attributes.position;
  const side = id === "L" ? -1 : 1;
  for (let i = 0; i < points.count; i++) {
    const x = Math.abs(points.getX(i));
    const y = points.getY(i);
    if (profile.rise && y < bottom) {
      points.setY(i, y + profile.rise * THREE.MathUtils.smoothstep(x, outer - 1.05, outer));
    }
    // Extend the stationary return into the pan's edge. Leave the front
    // of the liner inset so it clears the round cap and its pivot travel.
    if ((model === "dsi" || model === "dsixl") && points.getZ(i) >= back - 0.001 && x > outer - outerInset - 0.001) {
      points.setX(i, side * (outer - 0.018));
    }
  }
  geometry.computeVertexNormals();
  return geometry;
}
