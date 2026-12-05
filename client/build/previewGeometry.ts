// Build only. The browser receives ordinary indexed triangles and material groups.
import { MeshoptSimplifier } from "meshoptimizer";
import { mapGeometry, type GeometryData } from "../src/hardware/models/previewGeometry";

export async function simplifyPreview(parts: Record<string, unknown>) {
  await MeshoptSimplifier.ready;
  // Pinned meshoptimizer 0.22 exposes normal-aware simplification through this flag.
  MeshoptSimplifier.useExperimentalFeatures = true;
  mapGeometry(parts, simplify);
}

function weld(geometry: GeometryData, count: number) {
  const indices = new Uint32Array(count);
  const source: number[] = [];
  const material: number[] = [];
  const keys = new Map<string, number>();
  const groups = geometry.groups.length ? geometry.groups : [{ start: 0, count, materialIndex: 0 }];
  let next = 0;
  for (const group of groups) {
    if (group.start !== next) throw new Error("Preview material groups must cover consecutive triangles");
    const groupVertices = new Map<number, number>();
    for (let i = group.start; i < group.start + group.count; i++) {
      const vertex = geometry.index?.[i] ?? i;
      let id = groupVertices.get(vertex);
      if (id === undefined) {
        // Join triangle soup without crossing UV seams, hard edges or material boundaries.
        let key = String(group.materialIndex);
        for (const [name, values, size] of geometry.attributes) {
          const precision = name === "normal" ? 8 : name === "uv" ? 256 : 1024;
          for (let k = 0; k < size; k++) key += "," + Math.round(values[vertex * size + k] * precision);
        }
        id = keys.get(key);
        if (id === undefined) {
          id = source.length;
          keys.set(key, id);
          source.push(vertex);
          material.push(group.materialIndex ?? 0);
        }
        groupVertices.set(vertex, id);
      }
      indices[next++] = id;
    }
  }
  if (next !== count) throw new Error("Incomplete preview material groups");
  return { indices, source, material };
}

function simplify(geometry: GeometryData) {
  const positions = geometry.attributes.find(([name]) => name === "position")![1];
  const normals = geometry.attributes.find(([name]) => name === "normal")?.[1];
  const count = geometry.index?.length ?? positions.length / 3;
  if (!count) return;
  const { indices, source, material } = weld(geometry, count);
  const weldedPositions = new Float32Array(source.length * 3);
  const weldedNormals = new Float32Array(source.length * 3);
  source.forEach((vertex, i) => {
    weldedPositions.set(positions.subarray(vertex * 3, vertex * 3 + 3), i * 3);
    if (normals) weldedNormals.set(normals.subarray(vertex * 3, vertex * 3 + 3), i * 3);
  });
  // Seek 4% of the triangles. Cap the relative error at 0.65 mm on large
  // shells, and weight normals so a bevel cannot shade an entire face.
  const target = Math.min(count, Math.max(24, Math.round(count / 3 * 0.04) * 3));
  const scale = MeshoptSimplifier.getScale(weldedPositions, 3);
  const error = Math.min(0.05, 0.065 / scale);
  const lockMaterial = geometry.userData.previewLockMaterial;
  const locks = lockMaterial === undefined ? null : Uint8Array.from(material, m => Number(m === lockMaterial));
  delete geometry.userData.previewLockMaterial;
  const [reduced] = MeshoptSimplifier.simplifyWithAttributes(indices, weldedPositions, 3,
    weldedNormals, 3, [0.45, 0.45, 0.45], locks, target, error);

  if (geometry.groups.length) {
    geometry.groups = [];
    for (let i = 0; i < reduced.length; i += 3) {
      const materialIndex = material[reduced[i]];
      const previous = geometry.groups.at(-1);
      if (previous?.materialIndex === materialIndex) previous.count += 3;
      else geometry.groups.push({ start: i, count: 3, materialIndex });
    }
  }
  const [remap, used] = MeshoptSimplifier.compactMesh(reduced);
  geometry.index = used <= 65535 ? Uint16Array.from(reduced) : reduced;
  geometry.attributes = geometry.attributes.map(([name, values, size, normalized]) => {
    const ArrayType = values.constructor as typeof Float32Array;
    const result = new ArrayType(used * size);
    for (let i = 0; i < remap.length; i++) {
      if (remap[i] < used) result.set(values.subarray(source[i] * size, (source[i] + 1) * size), remap[i] * size);
    }
    return [name, result, size, normalized];
  });
}
