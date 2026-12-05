import { readAppearance, type ConsoleAppearance } from "./format";
import { PRODUCT_NAME } from "../brand";

export interface Configuration { name: string; appearance: ConsoleAppearance }
export const LIMIT = 32;
export const NAME_LIMIT = 48;
const STORE = "configurations";

export function cleanName(value: string) {
  const name = value.trim().normalize("NFC");
  if (!name || name.length > NAME_LIMIT || /[\u0000-\u001f\u007f]/.test(name)) throw new Error("Enter a name of 1–48 characters.");
  return name;
}

function openCollection() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open("dualscreen-console-configurations", 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    let blocked = false;
    open.onblocked = () => { blocked = true; reject(new Error(`Close other ${PRODUCT_NAME} tabs and try again.`)); };
    open.onerror = () => reject(new Error("Couldn’t open saved consoles in this browser."));
    open.onsuccess = () => { if (blocked) open.result.close(); else resolve(open.result); };
  });
}

export function readRecords(value: unknown): Configuration[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > LIMIT) throw new Error("Couldn’t read this saved console collection.");
  const names = new Set<string>();
  return value.map((record) => {
    if (typeof record?.name !== "string") throw new Error("A saved console has an invalid name.");
    const name = cleanName(record.name);
    if (names.has(name)) throw new Error("Two saved consoles have the same name.");
    names.add(name);
    return { name, appearance: readAppearance(record.appearance) };
  });
}

/** Serialize edits across tabs. Each transaction validates and updates the latest bounded collection. */
export async function collection(edit?: (items: Configuration[]) => Configuration[]) {
  const db = await openCollection();
  try {
    return await new Promise<Configuration[]>((resolve, reject) => {
      const tx = db.transaction(STORE, edit ? "readwrite" : "readonly");
      const store = tx.objectStore(STORE);
      let items: Configuration[];
      let failure: unknown;
      tx.oncomplete = () => resolve(items);
      tx.onabort = () => reject(failure ?? new Error("Couldn’t save the change. Check available browser storage and try again."));
      const get = store.get("saved");
      get.onsuccess = () => {
        try {
          items = readRecords(get.result);
          if (edit) { items = edit(items); store.put(items, "saved"); }
        } catch (error) { failure = error; tx.abort(); }
      };
    });
  } finally { db.close(); }
}

export function saveConsole(label: string, appearance: ConsoleAppearance, autoName = false) {
  return collection((items) => {
    if (items.length >= LIMIT) throw new Error(`You can keep ${LIMIT} consoles. Delete one to make room.`);
    const base = cleanName(label);
    let name = base;
    for (let n = 2; items.some((item) => item.name === name); n++) {
      if (!autoName) throw new Error("A console already has this name.");
      const suffix = ` (${n})`;
      name = base.slice(0, NAME_LIMIT - suffix.length) + suffix;
    }
    return [...items, { name, appearance: readAppearance(appearance) }];
  });
}

export function changeConsole(selected: string, newLabel?: string) {
  return collection((items) => {
    if (!items.some(({ name }) => name === selected)) throw new Error("This console has already been removed or renamed.");
    if (newLabel === undefined) return items.filter(({ name }) => name !== selected);
    const name = cleanName(newLabel);
    if (name !== selected && items.some((item) => item.name === name)) throw new Error("A console already has this name.");
    return items.map((item) => item.name === selected ? { ...item, name } : item);
  });
}
