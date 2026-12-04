import { CHARMS, MAX_CHARMS, STICKERS, STRAPS, accessoryIds, isAccessoryId } from "../hardware/accessories/catalog";
import { savedPlacement } from "../hardware/accessories/placement";
import { MODEL_NAMES, isCustomShell, isShellForModel, resolveShell } from "../hardware/palettes";
import type { ConsoleModel, Hardware } from "../store/profile";

export type ConsoleAppearance = Pick<Hardware, "model" | "shell" | "charms" | "stickers" | "strap" | "stickerPlacement">;
export const MAX_FILE_BYTES = 16 * 1024;
const FORMAT = "dualscreen-console";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fields(value: unknown, keys: string[]): value is Record<string, unknown> {
  return isRecord(value) && Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

function validList<T extends string>(catalog: Record<T, string>, value: unknown, limit: number) {
  if (!Array.isArray(value) || value.length > limit) throw new Error("Invalid accessory list.");
  const ids = accessoryIds(catalog, value, limit);
  if (ids.length !== value.length) throw new Error("Unknown or duplicate accessory.");
  return ids;
}

export function readAppearance(value: unknown, version?: 1 | 2): ConsoleAppearance {
  const keys = ["model", "shell", "charms", "stickers", "strap"];
  const extended = version === undefined ? isRecord(value) && "stickerPlacement" in value : version === 2;
  if (!fields(value, extended ? [...keys, "stickerPlacement"] : keys)) throw new Error("Invalid console appearance.");
  if (typeof value.model !== "string" || !Object.hasOwn(MODEL_NAMES, value.model)) throw new Error("Unknown console model.");
  const model = value.model as ConsoleModel;
  if (!isShellForModel(model, value.shell) || (!extended && isCustomShell(value.shell))) throw new Error("This shell colour is unavailable for the selected model.");
  if (value.strap !== null && !isAccessoryId(STRAPS, value.strap)) throw new Error("Unknown wrist strap.");
  const stickers = validList(STICKERS, value.stickers, Object.keys(STICKERS).length);
  const appearance = { model, shell: value.shell, charms: validList(CHARMS, value.charms, MAX_CHARMS), stickers, strap: value.strap };
  if (!extended) return appearance;
  const placement = value.stickerPlacement;
  const clean = savedPlacement(placement, stickers);
  if (!isRecord(placement) || Object.keys(placement).length !== Object.keys(clean).length) throw new Error("Invalid sticker placement.");
  return { ...appearance, stickerPlacement: clean };
}

export function snapshot({ model, shell, charms, stickers, strap, stickerPlacement }: Hardware): ConsoleAppearance {
  const appearance: ConsoleAppearance = { model, shell, charms, stickers, strap };
  if (isCustomShell(shell) || Object.keys(stickerPlacement ?? {}).length) appearance.stickerPlacement = stickerPlacement ?? {};
  return appearance;
}

export function appearanceName(appearance: ConsoleAppearance) {
  return `${MODEL_NAMES[appearance.model]} · ${resolveShell(appearance.model, appearance.shell).name}`;
}

export function exportConfiguration(appearance: ConsoleAppearance) {
  return JSON.stringify({ format: FORMAT, version: appearance.stickerPlacement ? 2 : 1, appearance: readAppearance(appearance) }, null, 2) + "\n";
}

export async function importConfiguration(file: File) {
  if (file.size > MAX_FILE_BYTES) throw new Error("Choose a console configuration file of 16 KB or less.");
  let data: unknown;
  try { data = JSON.parse(await file.text()); }
  catch { throw new Error("Choose a valid JSON console configuration file."); }
  if (!fields(data, ["format", "version", "appearance"]) || data.format !== FORMAT) throw new Error("Invalid console configuration.");
  if (data.version !== 1 && data.version !== 2) throw new Error("This console configuration version is unsupported.");
  return readAppearance(data.appearance, data.version);
}
