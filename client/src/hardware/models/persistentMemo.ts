import { useMemo } from "react";
import * as THREE from "three";
import { unpackGeometryAsset } from "./geometryAsset";

/**
 * Console shells are built procedurally and take a few hundred milliseconds of main-thread
 * work. This keeps what they build:
 *  - for the page's life (switching back to a model reuses its geometry and GPU buffers), and
 *  - in production, as a build artifact and in IndexedDB for the next visit.
 * Values come back bit-for-bit identical, so nothing about how the console looks changes.
 */

/** Set by Vite. Versions only change when the shape sources or format change. */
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

const partId = (cache: PersistentCache, key: string, deps: readonly unknown[]) => `${cache.name}|${key}|${depsSignature(deps)}`;

/** A procedural shape shared by the runtime and the production asset build. */
export function geometryPart<T>(cache: PersistentCache, key: string, create: () => T, deps: readonly unknown[] = []) {
  return { id: partId(cache, key, deps), cache, key, create, deps };
}

export function useGeometryPart<T>(part: ReturnType<typeof geometryPart<T>>) {
  return usePersistentMemo(part.cache, part.key, part.create, part.deps);
}

/**
 * `useMemo` whose result outlives the component. Callers must not dispose or mutate what
 * this returns: the same objects are handed to the next mount.
 */
export function usePersistentMemo<T>(cache: PersistentCache, key: string, factory: () => T, deps: readonly unknown[]): T {
  return useMemo(() => {
    const hit = cache.entries.get(key);
    if (hit && sameDeps(hit.deps, deps)) return hit.value as T;
    const id = partId(cache, key, deps);
    let value: T;
    const loaded = preloaded.get(id);
    if (loaded) {
      value = loaded.value as T;
      preloaded.delete(id);
      if (loaded.baked) queueSave(id, value);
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

const BUILD = typeof __GEOMETRY_BUILD__ === "string" && !import.meta.env.DEV ? __GEOMETRY_BUILD__ : null;
const HAS_STORAGE = BUILD !== null && typeof indexedDB !== "undefined";
const DB = "pictochat-shapes";
const STORE = "shapes";

/** Shapes read back for the console being shown, by id; each is used once. */
const preloaded = new Map<string, { value: unknown; baked: boolean }>();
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
  if (!HAS_STORAGE || !scope) return;
  let ids = manifests.get(scope);
  if (!ids) manifests.set(scope, (ids = new Set()));
  if (ids.has(id)) return;
  ids.add(id);
  scheduleSave();
}

function queueSave(id: string, value: unknown) {
  if (!HAS_STORAGE) return;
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

/** Prefer local cached shapes. A cold download can overlap the other startup work. */
export async function preloadPersistent(model: string, importsReady: Promise<unknown>): Promise<void> {
  if (!BUILD) return;
  const controller = new AbortController();
  const signal = controller.signal;
  let storageWait: ReturnType<typeof setTimeout> | undefined;
  let downloadWait: ReturnType<typeof setTimeout> | undefined;
  try {
    const cached = await Promise.race([
      readStorage(model, signal),
      new Promise<false>((resolve) => { storageWait = setTimeout(() => resolve(false), 150); }),
    ]);
    if (cached || manifests.has(model)) return;
    // A slow connection should still render procedurally. Give an in-flight
    // asset a short grace period once the renderer and model code are ready.
    void importsReady.then(() => {
      if (!signal.aborted) downloadWait = setTimeout(() => controller.abort(), 48);
    }, () => controller.abort());
    await Promise.race([
      readBakedModel(model, signal),
      new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true })),
    ]);
  } finally {
    clearTimeout(storageWait);
    clearTimeout(downloadWait);
    controller.abort();
  }
}

/** In the background, reads the other models' stored shapes so switching to them is instant too. */
export async function prefetchPersistent(models: string[]) {
  if (!HAS_STORAGE) return;
  for (const model of models) {
    if (model === scope || manifests.has(model)) continue;
    await new Promise((resolve) => (typeof requestIdleCallback === "function" ? requestIdleCallback(resolve, { timeout: 3000 }) : setTimeout(resolve, 200)));
    await readStorage(model, AbortSignal.timeout(1500));
  }
}

async function readBakedModel(model: string, signal: AbortSignal) {
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}assets/console-${model}-${BUILD}.meshbin`, { signal, priority: "low" });
    if (!response.ok) return;
    const bytes = await response.arrayBuffer();
    if (signal.aborted || manifests.has(model)) return;
    const asset = unpackGeometryAsset(bytes);
    for (const [id, stored] of Object.entries(asset)) {
      const value = decode(stored);
      if (value !== undefined && !preloaded.has(id)) preloaded.set(id, { value, baked: true });
    }
  } catch {
    // Missing assets, storage errors and timeouts leave procedural geometry available.
  }
}

function readStorage(model: string, signal: AbortSignal) {
  return (async () => {
    if (!HAS_STORAGE) return false;
    const db = await openDb();
    const store = db.transaction(STORE, "readonly").objectStore(STORE);
    const ids = await result(store.get(`${BUILD}|manifest|${model}`)) as string[] | undefined;
    if (!ids?.length || signal.aborted) return false;
    const values = await Promise.all(ids.map((id) => result(store.get(`${BUILD}|${id}`))));
    if (signal.aborted || manifests.has(model)) return false;
    ids.forEach((id, i) => {
      if (values[i] === undefined) return;
      const value = decode(values[i]);
      if (value !== undefined && !preloaded.has(id)) preloaded.set(id, { value, baked: false });
    });
    return values.every((value) => value !== undefined);
  })().catch(() => false);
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
