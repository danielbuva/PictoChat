import { useMemo } from "react";
import * as THREE from "three";

/**
 * Console shells are built procedurally and take a few hundred milliseconds of main-thread
 * work. This keeps what they build:
 *  - for the page's life (switching back to a model reuses its geometry and GPU buffers), and
 *  - in production, across page loads in IndexedDB, keyed to the exact build, so a reload
 *    reads the same bytes back instead of rebuilding them.
 * Values come back bit-for-bit identical, so nothing about how the console looks changes.
 */

/** Set by vite.config.ts at build time; a new build never reads an older build's shapes. */
declare const __GEOMETRY_BUILD__: string | undefined;

/** One per module, so a hot reload of the module (or of what it imports) rebuilds from fresh code. */
export interface PersistentCache {
  name: string;
  entries: Map<string, { deps: readonly unknown[]; value: unknown }>;
}

export const persistentCache = (name: string): PersistentCache => ({ name, entries: new Map() });

const sameDeps = (a: readonly unknown[], b: readonly unknown[]) =>
  a.length === b.length && a.every((value, i) => Object.is(value, b[i]));

/** Primitive deps go into the stored key; functions and objects are fixed per build. */
const depsSignature = (deps: readonly unknown[]) =>
  deps.map((d) => (typeof d === "number" || typeof d === "string" || typeof d === "boolean" ? String(d) : d === null ? "null" : typeof d)).join(",");

/**
 * `useMemo` whose result outlives the component. Callers must not dispose or mutate what
 * this returns: the same objects are handed to the next mount.
 */
export function usePersistentMemo<T>(cache: PersistentCache, key: string, factory: () => T, deps: readonly unknown[]): T {
  return useMemo(() => {
    const hit = cache.entries.get(key);
    if (hit && sameDeps(hit.deps, deps)) return hit.value as T;
    const id = `${cache.name}|${key}|${depsSignature(deps)}`;
    let value: T;
    if (preloaded.has(id)) {
      value = preloaded.get(id) as T;
      preloaded.delete(id);
    } else {
      value = factory();
      queueSave(id, value);
    }
    noteUse(id);
    cache.entries.set(key, { deps, value });
    return value;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

// ---- across page loads ------------------------------------------------------

const BUILD = !import.meta.env.DEV && typeof __GEOMETRY_BUILD__ === "string" && typeof indexedDB !== "undefined"
  ? `${__GEOMETRY_BUILD__}|${THREE.REVISION}` : null;
const DB = "pictochat-shapes";
const STORE = "shapes";

/** Shapes read back for the console being shown, by id; each is used once. */
const preloaded = new Map<string, unknown>();
/** Which ids each console model uses, so a reload reads only what it needs. */
let scope = "";
const manifests = new Map<string, Set<string>>();
const pending = new Map<string, unknown>();
let saveQueued = false;

/** The console model whose shapes are being built (set by the Stage before its children render). */
export function setPersistentScope(model: string) {
  scope = model;
}

function noteUse(id: string) {
  if (!BUILD || !scope) return;
  let ids = manifests.get(scope);
  if (!ids) manifests.set(scope, (ids = new Set()));
  if (ids.has(id)) return;
  ids.add(id);
  scheduleSave();
}

function queueSave(id: string, value: unknown) {
  if (!BUILD) return;
  pending.set(id, value);
  scheduleSave();
}

function scheduleSave() {
  if (saveQueued) return;
  saveQueued = true;
  const run = () => { saveQueued = false; void save(); };
  // Off the critical path: after the console has rendered and the page is idle.
  if (typeof requestIdleCallback === "function") requestIdleCallback(run, { timeout: 4000 });
  else setTimeout(run, 1500);
}

let dbPromise: Promise<IDBDatabase> | null = null;
function openDb() {
  dbPromise ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}

const done = (tx: IDBTransaction) => new Promise<void>((resolve, reject) => {
  tx.oncomplete = () => resolve();
  tx.onerror = tx.onabort = () => reject(tx.error);
});
const result = <R>(request: IDBRequest<R>) => new Promise<R>((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

let cleaned = false;
async function save() {
  if (!BUILD) return;
  try {
    const db = await openDb();
    const tx = db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    for (const [id, value] of pending) {
      const encoded = encode(value);
      if (encoded !== undefined) store.put(encoded, `${BUILD}|${id}`);
    }
    pending.clear();
    for (const [model, ids] of manifests) store.put([...ids], `${BUILD}|manifest|${model}`);
    if (!cleaned) {
      cleaned = true;
      // Drop what earlier builds stored.
      for (const key of await result(store.getAllKeys())) {
        if (typeof key === "string" && !key.startsWith(`${BUILD}|`)) store.delete(key);
      }
    }
    await done(tx);
  } catch {
    // Storage is an optimisation only (private mode, quota, blocked): build next time instead.
  }
}

/** Reads back the shapes a console model used last time, before the scene mounts. */
export async function preloadPersistent(model: string, budgetMs = 1500): Promise<void> {
  if (!BUILD) return;
  // Never hold the scene back for slow storage: anything not read in time is rebuilt.
  await Promise.race([readModel(model), new Promise((resolve) => setTimeout(resolve, budgetMs))]);
}

/** In the background, reads the other models' stored shapes so switching to them is instant too. */
export async function prefetchPersistent(models: string[]) {
  if (!BUILD) return;
  for (const model of models) {
    if (model === scope || manifests.has(model)) continue;
    await new Promise((resolve) => (typeof requestIdleCallback === "function" ? requestIdleCallback(resolve, { timeout: 3000 }) : setTimeout(resolve, 200)));
    await readModel(model);
  }
}

function readModel(model: string) {
  return (async () => {
    const db = await openDb();
    const store = db.transaction(STORE, "readonly").objectStore(STORE);
    const ids = await result(store.get(`${BUILD}|manifest|${model}`)) as string[] | undefined;
    if (!ids?.length) return;
    const values = await Promise.all(ids.map((id) => result(store.get(`${BUILD}|${id}`))));
    ids.forEach((id, i) => {
      if (values[i] === undefined) return;
      const value = decode(values[i]);
      if (value !== undefined && !preloaded.has(id)) preloaded.set(id, value);
    });
  })().catch(() => {});
}

// ---- encoding: plain data and BufferGeometry, nothing else ------------------

const UNSUPPORTED = Symbol("unsupported");

interface StoredGeometry {
  __geometry: 1;
  name: string;
  attributes: [string, THREE.TypedArray, number, boolean][];
  index: THREE.TypedArray | null;
  groups: { start: number; count: number; materialIndex?: number }[];
  drawRange: { start: number; count: number };
  userData: Record<string, unknown>;
  boundingBox: number[] | null;
  boundingSphere: number[] | null;
}

function encodeValue(value: unknown): unknown {
  if (value === null || typeof value === "number" || typeof value === "string" || typeof value === "boolean" || value === undefined) return value;
  if (value instanceof THREE.BufferGeometry) {
    if (Object.keys(value.morphAttributes).length) throw UNSUPPORTED;
    const attributes = Object.entries(value.attributes).map(([name, attr]) => {
      if ((attr as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) throw UNSUPPORTED;
      const a = attr as THREE.BufferAttribute;
      return [name, a.array, a.itemSize, a.normalized] as [string, THREE.TypedArray, number, boolean];
    });
    const stored: StoredGeometry = {
      __geometry: 1,
      name: value.name,
      attributes,
      index: value.index ? value.index.array : null,
      groups: value.groups.map((g) => ({ ...g })),
      drawRange: { ...value.drawRange },
      userData: JSON.parse(JSON.stringify(value.userData)),
      boundingBox: value.boundingBox ? [...value.boundingBox.min.toArray(), ...value.boundingBox.max.toArray()] : null,
      boundingSphere: value.boundingSphere ? [...value.boundingSphere.center.toArray(), value.boundingSphere.radius] : null,
    };
    return stored;
  }
  if (Array.isArray(value)) return value.map(encodeValue);
  if (Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, encodeValue(v)]));
  }
  throw UNSUPPORTED; // textures, materials, functions, vectors…: rebuilt each load
}

export function encode(value: unknown): unknown {
  try {
    return { value: encodeValue(value) };
  } catch (error) {
    if (error === UNSUPPORTED) return undefined;
    throw error;
  }
}

function decodeValue(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(decodeValue);
  const stored = value as StoredGeometry;
  if (stored.__geometry === 1) {
    const g = new THREE.BufferGeometry();
    g.name = stored.name;
    for (const [name, array, itemSize, normalized] of stored.attributes) g.setAttribute(name, new THREE.BufferAttribute(array, itemSize, normalized));
    if (stored.index) g.setIndex(new THREE.BufferAttribute(stored.index, 1));
    for (const group of stored.groups) g.addGroup(group.start, group.count, group.materialIndex);
    g.drawRange.start = stored.drawRange.start;
    g.drawRange.count = stored.drawRange.count;
    g.userData = stored.userData;
    if (stored.boundingBox) g.boundingBox = new THREE.Box3().setFromArray(stored.boundingBox);
    if (stored.boundingSphere) {
      const [x, y, z, r] = stored.boundingSphere;
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(x, y, z), r);
    }
    return g;
  }
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, decodeValue(v)]));
}

export function decode(stored: unknown): unknown {
  if (!stored || typeof stored !== "object" || !("value" in stored)) return undefined;
  return decodeValue((stored as { value: unknown }).value);
}
