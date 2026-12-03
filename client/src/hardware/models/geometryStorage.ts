/** Read the bytes without waiting for Three or the scene module to load. */
declare const __GEOMETRY_BUILD__: string | undefined;
export const BUILD = typeof __GEOMETRY_BUILD__ === "string" && !import.meta.env.DEV ? __GEOMETRY_BUILD__ : null;
export const HAS_STORAGE = BUILD !== null && typeof indexedDB !== "undefined";
const DB = "pictochat-shapes";
export const STORE = "shapes";

let dbPromise: Promise<IDBDatabase> | null = null;
export function openDb() {
  dbPromise ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}

export const result = <R>(request: IDBRequest<R>) => new Promise<R>((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

export async function readCachedGeometry(model: string, signal: AbortSignal) {
  if (!HAS_STORAGE) return;
  try {
    const db = await openDb();
    if (signal.aborted) return;
    const store = db.transaction(STORE, "readonly").objectStore(STORE);
    const ids = await result(store.get(`${BUILD}|manifest|${model}`)) as string[] | undefined;
    if (!ids?.length || signal.aborted) return;
    const values = await Promise.all(ids.map((id) => result(store.get(`${BUILD}|${id}`))));
    if (!signal.aborted) return { ids, values };
  } catch {
    // IndexedDB can be unavailable, for example when storage access is denied.
  }
}

export type StartupGeometry = { cache: NonNullable<Awaited<ReturnType<typeof readCachedGeometry>>> }
  | { asset: ArrayBuffer } | undefined;

export async function readStartupGeometry(model: string, importsReady: Promise<unknown>): Promise<StartupGeometry> {
  if (!BUILD) return;
  const controller = new AbortController();
  const { signal } = controller;
  let storageWait: ReturnType<typeof setTimeout> | undefined;
  let downloadWait: ReturnType<typeof setTimeout> | undefined;
  try {
    const cache = await Promise.race([
      readCachedGeometry(model, signal),
      new Promise<undefined>((resolve) => { storageWait = setTimeout(() => resolve(undefined), 150); }),
    ]);
    if (cache?.values.every((value) => value !== undefined)) return { cache };

    // Once the imports are ready, give an in-flight download a short grace period.
    void importsReady.then(() => {
      if (!signal.aborted) downloadWait = setTimeout(() => controller.abort(), 48);
    }, () => controller.abort());
    const response = await fetch(`${import.meta.env.BASE_URL}assets/console-${model}-${BUILD}.meshbin`, { signal, priority: "low" });
    if (response.ok) return { asset: await response.arrayBuffer() };
  } catch {
    // Slow connections and missing assets fall back to the procedural shapes.
  } finally {
    clearTimeout(storageWait);
    clearTimeout(downloadWait);
    controller.abort();
  }
}
