/** Read the bytes without waiting for Three or the scene module to load. */
interface BakedGeometry {
  digest: string;
  size: number;
  parts: readonly string[];
}

declare const __BAKED_GEOMETRY__: Readonly<Partial<Record<string, BakedGeometry>>>;
const bakedAssets = typeof __BAKED_GEOMETRY__ === "object" ? __BAKED_GEOMETRY__ : {};
export const bakedGeometry = (model: string) => bakedAssets[model];
export const assetDigests = new Set(Object.values(bakedAssets).flatMap((asset) => asset ? [asset.digest] : []));

export const STORAGE_HINT = "dualscreen:stored-shapes";

export function storedDigests() {
  try {
    const digests = (localStorage.getItem(STORAGE_HINT) ?? "").split("|");
    return new Set(digests.filter((digest) => assetDigests.has(digest)));
  } catch {
    // Browsers can deny localStorage independently of IndexedDB.
    return new Set<string>();
  }
}
