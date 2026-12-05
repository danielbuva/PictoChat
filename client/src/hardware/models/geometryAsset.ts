export const GEOMETRY_SERIALIZER_VERSION = 2;
const MAGIC = 0x31474350; // PCG1, little endian
const HEADER_BYTES = 8;
const align = (length: number) => Math.ceil(length / 8) * 8;

const arrays = {
  Int8Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array,
  Int32Array, Uint32Array, Float32Array, Float64Array,
};

export type FloatAxis = Uint32Array | { words: Uint32Array; indices: Uint8Array | Uint16Array | Uint32Array };
type EncodeFloat = (array: Float32Array, components: number) => { $float32Axes: FloatAxis[] } | undefined;

/** Store metadata as JSON and leave the GPU-ready typed arrays in an aligned binary tail. */
export function packGeometryAsset(parts: Record<string, unknown>, encodeFloat?: EncodeFloat) {
  const buffers: { bytes: Uint8Array; offset: number }[] = [];
  let size = 0;
  const json = JSON.stringify(parts, function (this: unknown, _key, value: unknown) {
    if (ArrayBuffer.isView(value) && !(value instanceof DataView)) {
      const itemSize = Array.isArray(this) && typeof this[0] === "string" && this[1] === value ? Number(this[2]) : 1;
      if (encodeFloat && value instanceof Float32Array) {
        const compact = encodeFloat(value, itemSize);
        if (compact) return compact;
      }
      const array = value as InstanceType<(typeof arrays)[keyof typeof arrays]>;
      const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
      const name = array.constructor.name;
      if (!Object.hasOwn(arrays, name)) throw new Error(`Unsupported geometry attribute: ${name}`);
      const offset = size;
      // Put the same byte of successive vertex components next to one another.
      // Modulo-256 differences are exact and compress well under Brotli.
      const lanes = array.BYTES_PER_ELEMENT * itemSize;
      const packed = new Uint8Array(bytes.length);
      let next = 0;
      for (let lane = 0; lane < lanes; lane++) {
        let previous = 0;
        for (let index = lane; index < bytes.length; index += lanes) {
          const byte = bytes[index];
          packed[next++] = byte - previous;
          previous = byte;
        }
      }
      buffers.push({ bytes: packed, offset });
      size += align(bytes.length);
      return { $array: name, offset, length: array.length, lanes };
    }
    if (typeof value === "number" && (!Number.isFinite(value) || Object.is(value, -0))) {
      return { $number: Object.is(value, -0) ? "-0" : String(value) };
    }
    return value;
  });
  const metadata = new TextEncoder().encode(json);
  const payload = align(HEADER_BYTES + metadata.length);
  const asset = new Uint8Array(payload + size);
  const header = new DataView(asset.buffer);
  header.setUint32(0, MAGIC, true);
  header.setUint32(4, metadata.length, true);
  asset.set(metadata, HEADER_BYTES);
  for (const { bytes, offset } of buffers) asset.set(bytes, payload + offset);
  return asset;
}

export function unpackGeometryAsset(asset: ArrayBuffer): Record<string, unknown> {
  const header = new DataView(asset);
  if (header.getUint32(0, true) !== MAGIC) throw new Error("Unsupported console geometry format");
  const metadataLength = header.getUint32(4, true);
  const payload = align(HEADER_BYTES + metadataLength);
  const metadata = new Uint8Array(asset, HEADER_BYTES, metadataLength);
  return JSON.parse(new TextDecoder().decode(metadata), (_key, value) => {
    if (!value || typeof value !== "object") return value;
    if (typeof value.$number === "string") return Number(value.$number);
    if (Object.hasOwn(value, "$float32Axes")) return restoreFloatAxes(value.$float32Axes);
    if (!Object.hasOwn(arrays, value.$array)) return value;
    const TypedArray = arrays[value.$array as keyof typeof arrays];
    if (!Number.isSafeInteger(value.offset) || value.offset < 0 || !Number.isSafeInteger(value.length) || value.length < 0) {
      throw new Error("Invalid console geometry buffer");
    }
    const packed = new Uint8Array(asset, payload + value.offset, value.length * TypedArray.BYTES_PER_ELEMENT);
    const bytes = new Uint8Array(packed.length);
    const lanes = value.lanes;
    if (!Number.isSafeInteger(lanes) || lanes < 1 || lanes > 32 || bytes.length % lanes !== 0) {
      throw new Error("Invalid console geometry stride");
    }
    let next = 0;
    for (let lane = 0; lane < lanes; lane++) {
      let previous = 0;
      for (let index = lane; index < bytes.length; index += lanes) {
        bytes[index] = previous = (previous + packed[next++]) & 255;
      }
    }
    return new TypedArray(bytes.buffer);
  });
}

function restoreFloatAxes(axes: FloatAxis[]) {
  if (!Array.isArray(axes) || axes.length < 1 || axes.length > 4) throw new Error("Invalid float attribute dimensions");
  const lengthOf = (axis: FloatAxis) => {
    if (axis instanceof Uint32Array) return axis.length;
    if (axis?.words instanceof Uint32Array && (axis.indices instanceof Uint8Array ||
      axis.indices instanceof Uint16Array || axis.indices instanceof Uint32Array)) return axis.indices.length;
    throw new Error("Invalid float attribute table");
  };
  const count = lengthOf(axes[0]);
  if (axes.some(axis => lengthOf(axis) !== count)) throw new Error("Inconsistent float attribute lengths");
  const result = new Uint32Array(count * axes.length);
  for (const [component, axis] of axes.entries()) {
    if (axis instanceof Uint32Array) {
      for (let i = 0; i < count; i++) result[i * axes.length + component] = axis[i];
    } else {
      for (let i = 0; i < count; i++) {
        const index = axis.indices[i];
        if (index >= axis.words.length) throw new Error("Invalid float attribute index");
        result[i * axes.length + component] = axis.words[index];
      }
    }
  }
  // Copy the bits through integers to retain signed zero and every NaN payload.
  return new Float32Array(result.buffer);
}
