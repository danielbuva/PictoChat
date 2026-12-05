export const CHARMS = {
  cat: "Lavender cat",
  star: "Honey star",
  heart: "Pixel heart",
  cartridge: "Pocket cartridge",
  strawberry: "Strawberry",
} as const;

export const STRAPS = {
  blue: "Blue woven",
  pink: "Pink silicone",
} as const;

export const STICKERS = {
  peach: "Peach",
  sprout: "Sprout",
  orbit: "Ringed planet",
  cloud: "Cloud",
  spark: "Sparkles",
  berry: "Berry soda",
} as const;

export type CharmId = keyof typeof CHARMS;
export type StrapId = keyof typeof STRAPS;
export type StickerId = keyof typeof STICKERS;
export const MAX_CHARMS = 3;

export function isAccessoryId<T extends string>(catalog: Record<T, string>, id: unknown): id is T {
  return typeof id === "string" && Object.hasOwn(catalog, id);
}

export function accessoryIds<T extends string>(catalog: Record<T, string>, saved: unknown, limit: number): T[] {
  if (!Array.isArray(saved)) return [];
  return [...new Set(saved.filter((id): id is T => isAccessoryId(catalog, id)))].slice(0, limit);
}
