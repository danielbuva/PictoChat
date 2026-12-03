/** Optional preview encoding. Final assets use the original float attributes and indices. */
type Attribute = [name: string, values: ArrayBufferView, size: number, normalized: boolean, scale?: number];
interface GeometryData {
  __geometry: 1;
  attributes: Attribute[];
}

const partialBodies: Readonly<Record<string, readonly string[]>> = {
  "DSLite|lite|": ["base", "lid", "barrel", "hingeBlend"],
  "Handheld|ds|": ["inner", "outer"],
  "Handheld|dsi|": ["base", "barrel", "ledKnuckle", "knuckle"],
  "Handheld|dsixl|": ["base", "barrel", "ledKnuckle", "knuckle"],
  "liteUnderside|pan|": ["pieces"],
};
const wholeBodies = new Set(["Handheld|ds:deck|", "Handheld|dsi:deck|", "dsiUnderside|pan|", "dsiXLUnderside|pan|"]);

export function compactPreviewPart(id: string, encoded: unknown) {
  const value = (encoded as { value: Record<string, unknown> }).value;
  if (wholeBodies.has(id)) mapGeometry(value, compact);
  else for (const name of partialBodies[id] ?? []) mapGeometry(value[name], compact);
}

export function expandPreviewPart(encoded: unknown) {
  mapGeometry(encoded, (geometry) => {
    geometry.attributes = geometry.attributes.map(([name, values, size, normalized, scale]) => scale
      ? [name, Float32Array.from(values as Int16Array, (value) => value / scale), size, normalized]
      : [name, values, size, normalized]);
  });
}

function mapGeometry(value: unknown, visit: (geometry: GeometryData) => void) {
  if (value === null || typeof value !== "object" || ArrayBuffer.isView(value)) return;
  const geometry = value as GeometryData;
  if (geometry.__geometry === 1) visit(geometry);
  else for (const item of Object.values(value)) mapGeometry(item, visit);
}

function compact(geometry: GeometryData) {
  geometry.attributes = geometry.attributes.map(([name, values, size, normalized]) => {
    if (!(values instanceof Float32Array) || normalized) return [name, values, size, normalized];
    // Body positions are in centimetres. Rounding to 0.000625 cm keeps the
    // preview transfer small while retaining the shape's fitted cut-outs.
    const scale = name === "position" ? 1600 : name === "uv" ? 1200 : 0;
    if (scale && values.every((value) => Number.isFinite(value) && Math.abs(value * scale) <= 32767)) {
      return [name, Int16Array.from(values, (value) => Math.round(value * scale)), size, false, scale];
    }
    if (name === "normal" && values.every((value) => value >= -1 && value <= 1)) {
      return [name, Int8Array.from(values, (value) => Math.round(value * 127)), size, true];
    }
    return [name, values, size, normalized];
  });
}
