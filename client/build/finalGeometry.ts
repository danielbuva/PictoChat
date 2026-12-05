import { brotliCompressSync, constants } from "node:zlib";
import { packGeometryAsset, unpackGeometryAsset, type FloatAxis } from "../src/hardware/models/geometryAsset";

export function packFinalGeometry(model: string, shapes: Record<string, unknown>) {
  const asset = packGeometryAsset(shapes, compactFloatAttribute);
  const original = packGeometryAsset(shapes);
  const restored = packGeometryAsset(unpackGeometryAsset(asset.buffer));
  if (Buffer.compare(original, restored) !== 0) throw new Error(`Final geometry lost precision for ${model}`);
  return asset;
}

// A hand-shaped shell often repeats a height, texture coordinate or normal
// component across many triangles, even when their complete vertices differ.
export function compactFloatAttribute(array: Float32Array, components: number) {
  if (array.length < 300 || components < 1 || components > 4) return;
  const words = new Uint32Array(array.buffer, array.byteOffset, array.length);
  const axes = Array.from({ length: components }, (_, component) => {
    const axis = new Uint32Array(words.length / components);
    for (let i = 0; i < axis.length; i++) axis[i] = words[i * components + component];
    return encodeAxis(axis);
  });
  if (axes.every(axis => axis instanceof Uint32Array)) return;
  const encoded = { $float32Axes: axes };
  if (compressedSize(encoded) < compressedSize({ original: ["", array, components] })) return encoded;
}

// Compare the packed bytes, including table, index and alignment overhead.
// The faster trial compression is build-only. The final build uses the selected layout for both Brotli and gzip.
function compressedSize(value: Record<string, unknown>) {
  return brotliCompressSync(packGeometryAsset(value), { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } }).byteLength;
}

function encodeAxis(axis: Uint32Array): FloatAxis {
  const dictionary = new Map<number, number>();
  const indices = new Uint32Array(axis.length);
  for (let i = 0; i < axis.length; i++) {
    const word = axis[i];
    let index = dictionary.get(word);
    if (index === undefined) {
      index = dictionary.size;
      dictionary.set(word, index);
    }
    indices[i] = index;
  }
  if (dictionary.size >= axis.length * 0.7) return axis;
  const IndexArray = dictionary.size <= 256 ? Uint8Array : dictionary.size <= 65536 ? Uint16Array : Uint32Array;
  const table = { words: Uint32Array.from(dictionary.keys()), indices: IndexArray.from(indices) };
  const sorted = Uint32Array.from(table.words).sort();
  const remap = new Uint32Array(sorted.length);
  sorted.forEach((word, index) => { remap[dictionary.get(word)!] = index; });
  const sortedTable = { words: sorted, indices: IndexArray.from(indices, index => remap[index]) };
  const orderedSize = compressedSize(table);
  const sortedSize = compressedSize(sortedTable);
  if (compressedSize({ axis }) <= Math.min(orderedSize, sortedSize)) return axis;
  return sortedSize < orderedSize ? sortedTable : table;
}
