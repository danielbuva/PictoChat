import { COMPOSE_H, COMPOSE_LINE_H, COMPOSE_W } from "@dualscreen/shared";
import { collection, LIMIT as CONSOLE_LIMIT, NAME_LIMIT, readRecords, type Configuration } from "../configurations/storage";
import { getLibrary } from "../library";
import { checkDrawingCapacity, listDrawings, mergeDrawings, SCRAPBOOK_LIMIT, ScrapbookFullError } from "../scrapbook/storage";
import { BackupError, BackupWriter, list, readBackup, requireBackup, verifyPart } from "./binary";
import { checkLibrary, exportLibrary, parseSlot, restoreLibrary } from "./library";
import { parseSettings, snapshotSettings, writeSettings } from "./settings";

const SLOT_KEY = "pc:slot";
const MAX_DRAWING_BYTES = 1024 * 1024;

function mergeConsoles(current: Configuration[], incoming: Configuration[]) {
  const combined = [...current];
  const names = new Map(current.map(({ name, appearance }) => [name, JSON.stringify(appearance)]));
  for (const item of incoming) {
    const appearance = JSON.stringify(item.appearance);
    let name = item.name;
    for (let n = 2; names.has(name) && names.get(name) !== appearance; n++) {
      const suffix = ` (${n})`;
      name = item.name.slice(0, NAME_LIMIT - suffix.length) + suffix;
    }
    if (names.has(name)) continue;
    names.set(name, appearance);
    combined.push({ name, appearance: item.appearance });
  }
  requireBackup(combined.length <= CONSOLE_LIMIT, "Make room in your saved consoles before restoring this backup.");
  return combined;
}

async function checkPng(png: Blob) {
  const header = new DataView(await png.slice(0, 33).arrayBuffer());
  const height = header.getUint32(20) - 2;
  requireBackup(header.getUint32(0) === 0x89504e47 && header.getUint32(4) === 0x0d0a1a0a &&
    header.getUint32(8) === 13 && header.getUint32(12) === 0x49484452 &&
    header.getUint32(16) === COMPOSE_W + 2 && height >= COMPOSE_LINE_H && height <= COMPOSE_H && height % COMPOSE_LINE_H === 0,
  "A scrapbook image in the backup is invalid.");
  const url = URL.createObjectURL(png.slice(0, png.size, "image/png"));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
  } catch {
    throw new BackupError("A scrapbook image in the backup is damaged.");
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function createBackup() {
  const settings = snapshotSettings();
  const slot = localStorage.getItem(SLOT_KEY);
  const [consoles, drawings] = await Promise.all([collection(), listDrawings()]);
  const writer = new BackupWriter();
  const games = await exportLibrary(writer);
  const scrapbook = [];
  for (const { bytes } of drawings.reverse()) {
    requireBackup(bytes instanceof ArrayBuffer && bytes.byteLength >= 33 && bytes.byteLength <= MAX_DRAWING_BYTES,
      "A scrapbook image is missing or too large.");
    const png = new Blob([bytes]);
    await checkPng(png);
    scrapbook.push(await writer.add(png));
  }
  return writer.finish({
    settings, consoles, games, scrapbook,
    slot: games.some(({ cartridges }) => cartridges.some(({ id }) => id === slot)) ? slot : null,
  });
}

export async function inspectBackup(file: Blob) {
  const reader = await readBackup(file);
  const { manifest } = reader;
  const settings = parseSettings(manifest.settings);
  const consoles = readRecords(list(manifest.consoles, CONSOLE_LIMIT));
  const games = await checkLibrary(reader, manifest.games);
  const slot = parseSlot(manifest.slot, games);
  const scrapbook: ArrayBuffer[] = [];
  for (const value of list(manifest.scrapbook, SCRAPBOOK_LIMIT)) {
    const png = reader.take(value, MAX_DRAWING_BYTES, 33);
    await verifyPart(png);
    await checkPng(png.blob);
    scrapbook.push(await png.blob.arrayBuffer());
  }
  reader.finish();
  mergeConsoles(await collection(), consoles);
  try {
    await checkDrawingCapacity(scrapbook);
  } catch (error) {
    if (error instanceof ScrapbookFullError) throw new BackupError("Make room in your scrapbook before restoring this backup.");
    throw error;
  }
  return {
    counts: {
      consoles: consoles.length,
      drawings: scrapbook.length,
      games: games.length,
      cartridges: games.reduce((count, game) => count + game.cartridges.length, 0),
      saves: games.filter((game) => game.saves.length).length,
    },
    async restore() {
      const apply = async () => {
        // Recheck the collections: another tab may have edited them since preview.
        mergeConsoles(await collection(), consoles);
        await checkDrawingCapacity(scrapbook);
        const keptSaves = await restoreLibrary(games);
        if (scrapbook.length) await mergeDrawings(scrapbook);
        if (consoles.length) await collection((current) => mergeConsoles(current, consoles));
        const savedCard = games.find((game) => game.cartridges.some((card) => card.id === slot));
        const restoreSlot = slot && savedCard && !localStorage.getItem(SLOT_KEY) &&
          (await getLibrary().list()).some((card) => card.id === slot && card.gameId === savedCard.gameId);
        writeSettings(settings);
        if (restoreSlot && !localStorage.getItem(SLOT_KEY)) localStorage.setItem(SLOT_KEY, slot);
        return { keptSaves };
      };
      const locks = navigator.locks;
      return locks ? locks.request("dualscreen-device-restore", apply) : apply();
    },
  };
}
