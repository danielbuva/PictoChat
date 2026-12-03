/** Read the bytes without waiting for Three or the scene module to load. */
declare const __GEOMETRY_BUILD__: string | undefined;
declare const __GEOMETRY_ASSET_SIZES__: Readonly<Record<string, number>>;
export const BUILD = typeof __GEOMETRY_BUILD__ === "string" && !import.meta.env.DEV ? __GEOMETRY_BUILD__ : null;
export const HAS_STORAGE = BUILD !== null && typeof indexedDB !== "undefined";
const DB = "pictochat-shapes";
export const STORE = "shapes";
const STORAGE_HINT = "pictochat:stored-shapes";

function storedModels() {
  try {
    const [version, ...models] = (localStorage.getItem(STORAGE_HINT) ?? "").split("|");
    return new Set(version === BUILD ? models : []);
  } catch {
    // Browsers can deny localStorage independently of IndexedDB.
    return new Set<string>();
  }
}

/** A hint for scheduling only. IndexedDB remains the source of truth. */
export function noteStoredModels(models: Iterable<string>) {
  try {
    const stored = storedModels();
    for (const model of models) stored.add(model);
    localStorage.setItem(STORAGE_HINT, [BUILD, ...stored].join("|"));
  } catch {
    // A missing hint only allows the next visit to start the asset a little earlier.
  }
}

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

const GEOMETRY_STORAGE_WAIT_MS = 150;
const GEOMETRY_DOWNLOAD_GRACE_MS = 48;

// Main-thread savings from baked shapes on the reference desktop, including their decode.
const BAKED_CPU_SAVINGS_MS: Readonly<Record<string, number>> = {
  lite: 200, phat: 116, dsi: 52, dsixl: 98,
};

let cpuScale: number | undefined;
function estimateBakedSavings(model: string) {
  if (cpuScale === undefined) {
    const start = performance.now();
    let sum = 0;
    // A small sample of the floating-point work typical of the procedural builders.
    for (let i = 1; i <= 12000; i++) sum += Math.sqrt(i + Math.sin(sum) * 0.1);
    const duration = performance.now() - start;
    cpuScale = Number.isFinite(sum) ? Math.max(0.5, Math.min(8, duration / 0.4)) : 1;
  }
  return (BAKED_CPU_SAVINGS_MS[model] ?? 50) * cpuScale;
}

export function geometryDownloadDeadline(startedAt: number, importsAt: number, now: number, eta: number, savings: number) {
  const usual = importsAt + GEOMETRY_DOWNLOAD_GRACE_MS;
  // In the old path a stalled storage lookup could use the full allowance before fetch.
  const hard = Math.max(startedAt + GEOMETRY_STORAGE_WAIT_MS, importsAt) + GEOMETRY_DOWNLOAD_GRACE_MS;
  const worthwhile = Math.min(hard, importsAt + savings);
  if (now + eta <= worthwhile) return worthwhile;
  // An obviously slow transfer can give up the remaining grace. Leave room for
  // variation between chunks close to the decision boundary.
  if (Number.isFinite(eta) && eta > 2 * Math.max(0, worthwhile - now) + 40) return now;
  return usual;
}

async function readProgressiveAsset(response: Response, size: number, progress: (received: number) => void) {
  if (!size || !response.body) return response.arrayBuffer();
  const asset = new ArrayBuffer(size);
  const bytes = new Uint8Array(asset);
  const reader = response.body.getReader();
  let received = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return received === size ? asset : undefined;
      if (received + value.length > size) return undefined;
      bytes.set(value, received);
      received += value.length;
      progress(received);
    }
  } finally {
    reader.releaseLock();
  }
}

export async function readStartupGeometry(model: string, importsReady: Promise<unknown>): Promise<StartupGeometry> {
  if (!BUILD) return;
  const size = typeof __GEOMETRY_ASSET_SIZES__ === "undefined" ? 0 : __GEOMETRY_ASSET_SIZES__[model] ?? 0;
  const controller = new AbortController();
  const { signal } = controller;
  const startedAt = performance.now();
  let storageWait: ReturnType<typeof setTimeout> | undefined;
  let downloadWait: ReturnType<typeof setTimeout> | undefined;
  let importsAt: number | undefined;
  let deadline: number | undefined;
  let firstAt: number | undefined;
  let firstBytes = 0;
  let received = 0;
  let eta = Infinity;
  let savings = 0;
  let source = "procedural";

  function updateDeadline(now: number) {
    if (importsAt === undefined || signal.aborted) return;
    const next = geometryDownloadDeadline(startedAt, importsAt, now, eta, savings);
    if (next === deadline) return;
    deadline = next;
    clearTimeout(downloadWait);
    if (next <= now) controller.abort();
    else downloadWait = setTimeout(() => controller.abort(), next - now);
  }

  function onProgress(bytes: number) {
    received = bytes;
    if (bytes >= size) {
      eta = 0;
      return;
    }
    const now = performance.now();
    if (firstAt === undefined) {
      firstAt = now;
      firstBytes = bytes;
      return;
    }
    // Wait for a measurable span across chunks before using the observed rate.
    if (now - firstAt < 8 || bytes - firstBytes < 64 * 1024) return;
    eta = (size - bytes) * (now - firstAt) / (bytes - firstBytes);
    updateDeadline(now);
  }

  async function download() {
    try {
      const response = await fetch(`${import.meta.env.BASE_URL}assets/console-${model}-${BUILD}.meshbin`, { signal, priority: "low" });
      if (response.ok) return await readProgressiveAsset(response, size, onProgress);
    } catch {
      // Slow connections and missing assets fall back to the procedural shapes.
    }
  }

  // On a cold visit the IndexedDB open can wait behind script evaluation.
  // Start the transfer now when no prior save suggests a storage hit.
  const earlyDownload = storedModels().has(model) ? undefined : download();
  try {
    const cache = await Promise.race([
      readCachedGeometry(model, signal),
      new Promise<undefined>((resolve) => { storageWait = setTimeout(() => resolve(undefined), GEOMETRY_STORAGE_WAIT_MS); }),
    ]);
    if (cache?.values.every((value) => value !== undefined)) {
      source = "indexeddb";
      return { cache };
    }
    void importsReady.then(() => {
      if (signal.aborted) return;
      importsAt = performance.now();
      savings = estimateBakedSavings(model);
      updateDeadline(performance.now());
    }, () => controller.abort());
    const asset = await (earlyDownload ?? download());
    if (asset) {
      source = "baked";
      return { asset };
    }
  } finally {
    clearTimeout(storageWait);
    clearTimeout(downloadWait);
    controller.abort();
    if (import.meta.env.VITE_SCENE_HOOK) performance.mark("console-geometry-policy", {
      detail: {
        model, source, received, size, savings: Math.round(savings),
        importsMs: importsAt === undefined ? null : Math.round(importsAt - startedAt),
        budgetMs: deadline === undefined ? null : Math.round(deadline - startedAt),
        estimateMs: Number.isFinite(eta) ? Math.round(eta) : null,
        elapsedMs: Math.round(performance.now() - startedAt),
      },
    });
  }
}
