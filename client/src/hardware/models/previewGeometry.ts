/** Optional preview encoding. Final assets use the original float attributes and indices. */
import type { TypedArray } from "three";

type Attribute = [name: string, values: TypedArray, size: number, normalized: boolean, scale?: number];
export interface GeometryData {
  __geometry: 1;
  attributes: Attribute[];
  userData: { previewLockMaterial?: number };
  groups: { start: number; count: number; materialIndex?: number }[];
  index: Uint32Array | Uint16Array | null;
}

export function compactPreviewParts(parts: Record<string, unknown>) {
  mapGeometry(parts, compact);
}

export function expandPreviewPart(encoded: unknown) {
  mapGeometry(encoded, (geometry) => {
    geometry.attributes = geometry.attributes.map(([name, values, size, normalized, scale]) => scale
      ? [name, Float32Array.from(values as Int16Array, (value) => value / scale), size, normalized]
      : [name, values, size, normalized]);
  });
}

export function mapGeometry(value: unknown, visit: (geometry: GeometryData) => void) {
  if (value === null || typeof value !== "object" || ArrayBuffer.isView(value)) return;
  const geometry = value as GeometryData;
  if (geometry.__geometry === 1) visit(geometry);
  else for (const item of Object.values(value)) mapGeometry(item, visit);
}

function compact(geometry: GeometryData) {
  geometry.attributes = geometry.attributes.map(([name, values, size, normalized]) => {
    if (!(values instanceof Float32Array) || normalized) return [name, values, size, normalized];
    // Body positions are in centimetres. Rounding to about 0.002 cm keeps the
    // preview transfer small while retaining the shape's fitted cut-outs.
    const scale = name === "position" ? 512 : name === "uv" ? 256 : 0;
    if (scale && values.every((value) => Number.isFinite(value) && Math.abs(value * scale) <= 32767)) {
      return [name, Int16Array.from(values, (value) => Math.round(value * scale)), size, false, scale];
    }
    if (name === "normal" && values.every((value) => value >= -1 && value <= 1)) {
      return [name, Int8Array.from(values, (value) => Math.round(value * 127)), size, true];
    }
    return [name, values, size, normalized];
  });
}
