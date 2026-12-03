import { CHARMS, MAX_CHARMS, STICKERS, STRAPS, accessoryIds, isAccessoryId } from "../hardware/accessories/catalog";
import { MODEL_NAMES, MODEL_SHELLS, isShellForModel } from "../hardware/palettes";
import type { ConsoleModel, Hardware } from "../store/profile";

export type ConsoleAppearance = Pick<Hardware, "model" | "shell" | "charms" | "stickers" | "strap">;
export const MAX_FILE_BYTES = 16 * 1024;
const FORMAT = "pictochat-console";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fields(value: unknown, keys: string[]): value is Record<string, unknown> {
  return isRecord(value) && Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

function validList<T extends string>(catalog: Record<T, string>, value: unknown, limit: number) {
  if (!Array.isArray(value) || value.length > limit) throw new Error("Invalid accessory list.");
  const ids = accessoryIds(catalog, value, limit);
  if (ids.length !== value.length) throw new Error("The configuration contains an unknown or duplicate accessory.");
  return ids;
}

export function readAppearance(value: unknown): ConsoleAppearance {
  if (!fields(value, ["model", "shell", "charms", "stickers", "strap"])) throw new Error("Expected console appearance and accessories.");
  if (typeof value.model !== "string" || !Object.hasOwn(MODEL_NAMES, value.model)) throw new Error("Unknown console model.");
  const model = value.model as ConsoleModel;
  if (!isShellForModel(model, value.shell)) throw new Error("This shell colour is unavailable for the selected model.");
  if (value.strap !== null && !isAccessoryId(STRAPS, value.strap)) throw new Error("Unknown wrist strap.");
  return { model, shell: value.shell, charms: validList(CHARMS, value.charms, MAX_CHARMS),
    stickers: validList(STICKERS, value.stickers, Object.keys(STICKERS).length), strap: value.strap };
}

export function snapshot({ model, shell, charms, stickers, strap }: Hardware): ConsoleAppearance {
  return readAppearance({ model, shell, charms, stickers, strap });
}

export function appearanceName(appearance: ConsoleAppearance) {
  return `${MODEL_NAMES[appearance.model]} · ${MODEL_SHELLS[appearance.model][appearance.shell].name}`;
}

export function exportConfiguration(appearance: ConsoleAppearance) {
  return JSON.stringify({ format: FORMAT, version: 1, appearance: readAppearance(appearance) }, null, 2) + "\n";
}

export async function importConfiguration(file: File) {
  if (file.size > MAX_FILE_BYTES) throw new Error("Choose a console configuration file of 16 KB or less.");
  let data: unknown;
  try { data = JSON.parse(await file.text()); }
  catch { throw new Error("Choose a valid JSON console configuration file."); }
  if (!fields(data, ["format", "version", "appearance"]) || data.format !== FORMAT) throw new Error("This file is not a PictoChat console configuration.");
  if (data.version !== 1) throw new Error("This console configuration version is unsupported.");
  return readAppearance(data.appearance);
}
