import { createContext, useContext, useMemo } from "react";
import * as THREE from "three";
import { expandPreviewPart } from "./previewGeometry";
import {
  bakedCacheKey, HAS_STORAGE, isCurrentGeometryKey, noteStoredModels, openDb,
  proceduralCacheKey, result, SOURCE_BUILD, STORE, type StartupGeometry,
} from "./geometryStorage";

/**
 * Console shells are built procedurally and take a few hundred milliseconds of main-thread
 * work. This keeps what they build:
 *  - for the page's life (switching back to a model reuses its geometry and GPU buffers), and
 *  - in production, as a build artifact and in IndexedDB for the next visit.
 * Values come back bit-for-bit identical, so nothing about how the console looks changes.
 */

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
export function geometryPart<T>(cache: PersistentCache, key: string, create: (preview?: boolean) => T, deps: readonly unknown[] = []) {
  return { id: partId(cache, key, deps), cache, key, create, deps };
}

export const BodyPreview = createContext<Readonly<Record<string, unknown>> | undefined>(undefined);

export function useGeometryPart<T>(part: ReturnType<typeof geometryPart<T>>) {
  const preview = useContext(BodyPreview)?.[part.id] as T | undefined;
  return usePersistentMemo(part.cache, part.key, part.create, part.deps, preview);
}

export function decodeBodyPreview(shapes: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(shapes).map(([id, value]) => {
    expandPreviewPart(value);
    return [id, decode(value)];
  }));
}

export function disposeBodyPreview(value: unknown) {
  if (value instanceof THREE.BufferGeometry) value.dispose();
  else if (value && typeof value === "object") Object.values(value).forEach(disposeBodyPreview);
}

/**
 * `useMemo` whose result outlives the component. Callers must not dispose or mutate what
 * this returns: the same objects are handed to the next mount.
 */
export function usePersistentMemo<T>(cache: PersistentCache, key: string, factory: () => T, deps: readonly unknown[], preview?: T): T {
  return useMemo(() => {
    if (preview !== undefined) return preview;
    const hit = cache.entries.get(key);
    if (hit && sameDeps(hit.deps, deps)) return hit.value as T;
    const id = partId(cache, key, deps);
    let value: T;
    const loaded = preloaded.get(id);
    if (loaded) {
      value = loaded.value as T;
      preloaded.delete(id);
      if (loaded.digest) queueSave(bakedCacheKey(loaded.digest, id), value);
      else if (loaded.save) queueSave(proceduralCacheKey(id), value);
    } else {
      value = factory();
      queueSave(proceduralCacheKey(id), value);
    }
    noteUse(id, loaded?.procedural ?? true);
    cache.entries.set(key, { deps, value });
    return value;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview, ...deps]);
}

// ---- across page loads ------------------------------------------------------

/** Shapes read back for the console being shown, by id; each is used once. */
const preloaded = new Map<string, { value: unknown; procedural: boolean; digest?: string; save?: boolean }>();
/** Which ids each console model uses, so a reload reads only what it needs. */
let scope = "";
const manifests = new Map<string, Set<string>>();
const pending = new Map<string, unknown>();
let saveQueued = false;

/** The console model whose shapes are being built (set by the Stage before its children render). */
export function setPersistentScope(model: string) {
  scope = model;
}

function noteUse(id: string, procedural: boolean) {
  if (!HAS_STORAGE || !scope) return;
  let ids = manifests.get(scope);
  if (!ids) {
    manifests.set(scope, (ids = new Set()));
    scheduleSave();
  }
  if (!procedural || ids.has(id)) return;
  ids.add(id);
  scheduleSave();
}

function queueSave(key: string, value: unknown) {
  if (!HAS_STORAGE) return;
  pending.set(key, value);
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

const done = (tx: IDBTransaction) => new Promise<void>((resolve, reject) => {
  tx.oncomplete = () => resolve();
  tx.onerror = tx.onabort = () => reject(tx.error);
});
let cleaned = false;
async function save() {
  if (!SOURCE_BUILD) return;
  try {
    const db = await openDb();
    const tx = db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    for (const [key, value] of pending) {
      const encoded = encode(value);
      if (encoded !== undefined) store.put(encoded, key);
    }
    pending.clear();
    for (const [model, ids] of manifests) store.put([...ids], proceduralCacheKey(`manifest|${model}`));
    if (!cleaned) {
      cleaned = true;
      // Keep matching baked assets across source-only rebuilds.
      for (const key of await result(store.getAllKeys())) {
        if (typeof key === "string" && !isCurrentGeometryKey(key)) store.delete(key);
      }
    }
    await done(tx);
    noteStoredModels(manifests.keys());
  } catch {
    // Storage is an optimisation only (private mode, quota, blocked): build next time instead.
  }
}

/** Install the selected model's shapes before it mounts. */
export function installModelGeometry(geometry: StartupGeometry) {
  if (!geometry) return false;
  let installed = false;
  try {
    if (geometry.cache) {
      for (const { id, encoded, procedural } of geometry.cache.shapes) {
        const value = decode(encoded);
        if (value !== undefined && !preloaded.has(id)) preloaded.set(id, { value, procedural });
      }
      installed = geometry.cache.hasModelGeometry;
    }
  } catch {
    // Unreadable IndexedDB entries leave the procedural generators available.
  }
  const shapes = geometry.asset?.shapes ?? geometry.procedural;
  if (!shapes) return installed;
  try {
    const digest = geometry.asset?.digest;
    for (const [id, stored] of Object.entries(shapes)) {
      const value = decode(stored);
      const previous = preloaded.get(id);
      if (value !== undefined && (!previous || (digest && previous.procedural))) {
        preloaded.set(id, { value, procedural: !digest, digest, save: true });
      }
    }
    return true;
  } catch {
    // An unreadable asset leaves the local procedural generators available.
    return installed;
  }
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
