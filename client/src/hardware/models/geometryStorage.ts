/** Read the bytes without waiting for Three or the scene module to load. */
interface BakedGeometry {
  digest: string;
  size: number;
  parts: readonly string[];
}

declare const __GEOMETRY_SOURCE__: string | undefined;
declare const __BAKED_GEOMETRY__: Readonly<Partial<Record<string, BakedGeometry>>>;
export const SOURCE_BUILD = typeof __GEOMETRY_SOURCE__ === "string" && !import.meta.env.DEV ? __GEOMETRY_SOURCE__ : null;
const bakedAssets = typeof __BAKED_GEOMETRY__ === "object" ? __BAKED_GEOMETRY__ : {};
export const bakedGeometry = (model: string) => bakedAssets[model];
const assetDigests = new Set(Object.values(bakedAssets).flatMap((asset) => asset ? [asset.digest] : []));
export const HAS_STORAGE = SOURCE_BUILD !== null && typeof indexedDB !== "undefined";
const DB = "dualscreen-shapes";
export const STORE = "shapes";
const STORAGE_HINT = "dualscreen:stored-shapes";

export const proceduralCacheKey = (id: string) => `${SOURCE_BUILD}|${id}`;
export const bakedCacheKey = (digest: string, id: string) => `baked|${digest}|${id}`;

export function isCurrentGeometryKey(key: string) {
  if (key.startsWith(`${SOURCE_BUILD}|`)) return true;
  const [kind, digest] = key.split("|", 2);
  return kind === "baked" && assetDigests.has(digest);
}

export function storedDigests() {
  try {
    const digests = (localStorage.getItem(STORAGE_HINT) ?? "").split("|");
    return new Set(digests.filter((digest) => assetDigests.has(digest)));
  } catch {
    // Browsers can deny localStorage independently of IndexedDB.
    return new Set<string>();
  }
}

/** A hint for scheduling only. IndexedDB remains the source of truth. */
export function noteStoredModels(models: Iterable<string>) {
  try {
    const stored = storedDigests();
    const before = stored.size;
    for (const model of models) {
      const digest = bakedAssets[model]?.digest;
      if (digest) stored.add(digest);
    }
    if (stored.size !== before) localStorage.setItem(STORAGE_HINT, [...stored].join("|"));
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

interface CachedShape {
  id: string;
  encoded: unknown;
  procedural: boolean;
}

export interface CachedGeometry {
  shapes: CachedShape[];
  hasModelGeometry: boolean;
}

export async function readCachedGeometry(model: string, signal: AbortSignal) {
  if (!HAS_STORAGE) return;
  try {
    const db = await openDb();
    if (signal.aborted) return;
    const store = db.transaction(STORE, "readonly").objectStore(STORE);
    const procedural = await result(store.get(proceduralCacheKey(`manifest|${model}`))) as string[] | undefined;
    if (signal.aborted) return;
    const asset = bakedAssets[model];
    const readShape = async (id: string, key: string, procedural: boolean): Promise<CachedShape> =>
      ({ id, encoded: await result(store.get(key)), procedural });
    const shapes = await Promise.all([
      ...(procedural ?? []).map((id) => readShape(id, proceduralCacheKey(id), true)),
      ...(asset ? asset.parts.map((id) => readShape(id, bakedCacheKey(asset.digest, id), false)) : []),
    ]);
    if (signal.aborted) return;
    // A previously downloaded shape takes precedence over a procedural fallback.
    const byId = new Map(shapes.filter(({ encoded }) => encoded !== undefined).map((shape) => [shape.id, shape]));
    if (byId.size) return {
      shapes: [...byId.values()],
      hasModelGeometry: asset?.parts.every((id) => byId.has(id)) ?? false,
    } satisfies CachedGeometry;
  } catch {
    // IndexedDB can be unavailable, for example when storage access is denied.
  }
}

export type StartupGeometry = {
  cache?: CachedGeometry;
  asset?: { shapes: Record<string, unknown>; digest: string };
  procedural?: Record<string, unknown>;
} | undefined;

const GEOMETRY_STORAGE_WAIT_MS = 150;
const STARTUP_DOWNLOAD_LIMIT_MS = 2500;
const SWITCH_DOWNLOAD_LIMIT_MS = 4000;
// The stream exposes decoded bytes, including when the server sends Brotli.
const PRIOR_BYTES_PER_MS = 32 * 1024;
const PRIOR_FIRST_SAMPLE_MS = 40;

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

export const estimatedWorkerBuildMs = (model: string) => estimateBakedSavings(model) + 65;

/** A useful sample grants the transfer time to finish, unless it stalls. */
export function shouldBuildSwitchGeometry(now: number, cacheMissAt: number, remaining: number, buildMs: number, sample?: RateSample) {
  if (remaining === 0) return false;
  if (!sample) return now - cacheMissAt >= Math.min(110, buildMs / 2);
  return (now - sample.at) + remaining / sample.bytesPerMs > buildMs;
}

interface RateSample {
  at: number;
  bytesPerMs: number;
}

export function geometryDownloadDeadline(importsAt: number, now: number, remaining: number, savings: number, sample?: RateSample) {
  const ceiling = importsAt + STARTUP_DOWNLOAD_LIMIT_MS;
  if (remaining === 0) return ceiling;
  // Waiting without progress uses up the advantage over building now. A fresh
  // sample moves the deadline as the remaining transfer time changes.
  const worthwhileUntil = sample
    ? sample.at + savings - remaining / sample.bytesPerMs
    : importsAt + savings - (PRIOR_FIRST_SAMPLE_MS + remaining / PRIOR_BYTES_PER_MS);
  return Math.min(ceiling, Math.max(now, worthwhileUntil));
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

export type DownloadGeometry = (url: string, size: number, signal: AbortSignal, progress: (received: number) => void) =>
  Promise<Record<string, unknown> | undefined>;

async function downloadWithoutWorker(url: string, size: number, signal: AbortSignal, progress: (received: number) => void) {
  const response = await fetch(url, { signal, priority: "low" });
  if (!response.ok) return;
  const bytes = await readProgressiveAsset(response, size, progress);
  if (bytes) return (await import("./geometryAsset")).unpackGeometryAsset(bytes);
}

export const readStartupGeometry = (model: string, importsReady: Promise<unknown>, onCacheMiss?: () => void,
  download?: DownloadGeometry, startupCancel?: AbortSignal) =>
  readGeometry(model, importsReady, onCacheMiss, download, undefined, startupCancel);
type BuildGeometry = (signal: AbortSignal) => Promise<Record<string, unknown> | undefined>;
export const readSwitchGeometry = (model: string, onCacheMiss?: () => void, download?: DownloadGeometry, build?: BuildGeometry) =>
  readGeometry(model, undefined, onCacheMiss, download, build);

async function readGeometry(model: string, importsReady?: Promise<unknown>, onCacheMiss?: () => void,
  downloadAsset = downloadWithoutWorker, build?: BuildGeometry, startupCancel?: AbortSignal): Promise<StartupGeometry> {
  const assetInfo = bakedAssets[model];
  if (!assetInfo || startupCancel?.aborted) return;
  const { digest, size } = assetInfo;
  const controller = new AbortController();
  const { signal } = controller;
  const cancel = () => controller.abort();
  startupCancel?.addEventListener("abort", cancel, { once: true });
  const startedAt = performance.now();
  let storageWait: ReturnType<typeof setTimeout> | undefined;
  let downloadWait: ReturnType<typeof setTimeout> | undefined;
  let importsAt: number | undefined;
  let deadline: number | undefined;
  let firstAt: number | undefined;
  let firstBytes = 0;
  let received = 0;
  let rate: RateSample | undefined;
  let cacheChecked = false;
  let savings: number | undefined;
  let source = "procedural";
  let reconsider: (() => void) | undefined;
  let raceTimer: ReturnType<typeof setTimeout> | undefined;
  let builder: AbortController | undefined;

  function armDeadline(next: number, now: number) {
    if (next === deadline) return;
    deadline = next;
    clearTimeout(downloadWait);
    if (next <= now) controller.abort();
    else downloadWait = setTimeout(() => controller.abort(), next - now);
  }

  function updateStartupDeadline() {
    if (!cacheChecked || importsAt === undefined || signal.aborted) return;
    savings ??= estimateBakedSavings(model);
    const now = performance.now();
    armDeadline(geometryDownloadDeadline(importsAt, now, size - received, savings, rate), now);
  }

  function onProgress(bytes: number) {
    received = bytes;
    if (!importsReady && !build) return;
    if (bytes === size) {
      updateStartupDeadline();
      return;
    }
    const now = performance.now();
    if (firstAt === undefined) {
      firstAt = now;
      firstBytes = bytes;
      updateStartupDeadline();
      return;
    }
    // Early chunks can arrive in bursts while the model's code is still in flight.
    const span = now - firstAt;
    const sampledBytes = bytes - firstBytes;
    if (span >= 40 && now - (rate?.at ?? firstAt) >= 16 && sampledBytes >= Math.min(512 * 1024, size / 10)) {
      rate = { at: now, bytesPerMs: sampledBytes / span };
    }
    updateStartupDeadline();
    reconsider?.();
  }

  async function download() {
    try {
      const url = new URL(`${import.meta.env.BASE_URL}assets/console-${model}-${digest}.meshbin`, document.baseURI).href;
      return await downloadAsset(url, size, signal, onProgress);
    } catch {
      // Slow connections and missing assets fall back to the procedural shapes.
    }
  }

  // On a cold visit the IndexedDB open can wait behind script evaluation.
  // Start the transfer now when no prior save suggests a storage hit.
  if (importsReady) {
    void importsReady.then(() => {
      importsAt = performance.now();
      updateStartupDeadline();
    }, () => controller.abort());
  } else {
    armDeadline(startedAt + SWITCH_DOWNLOAD_LIMIT_MS, startedAt);
  }
  const likelyStored = storedDigests().has(digest);
  const earlyDownload = likelyStored ? undefined : download();
  try {
    const cache = await Promise.race([
      readCachedGeometry(model, signal),
      new Promise<undefined>((resolve) => { storageWait = setTimeout(() => resolve(undefined), GEOMETRY_STORAGE_WAIT_MS); }),
    ]);
    if (startupCancel?.aborted) return;
    if (cache?.hasModelGeometry) {
      source = "indexeddb";
      return { cache };
    }
    cacheChecked = true;
    if (!likelyStored) onCacheMiss?.();
    updateStartupDeadline();
    const baked = earlyDownload ?? download();
    if (build) {
      const cacheMissAt = performance.now();
      const buildMs = estimatedWorkerBuildMs(model);
      let startBuild!: () => void;
      const procedural = new Promise<Record<string, unknown> | undefined>((resolve) => {
        startBuild = () => {
          if (builder) return;
          builder = new AbortController();
          void build(builder.signal).then(resolve, () => resolve(undefined));
        };
      });
      reconsider = () => {
        clearTimeout(raceTimer);
        if (builder) return;
        if (shouldBuildSwitchGeometry(performance.now(), cacheMissAt, size - received, buildMs, rate)) startBuild();
        else raceTimer = setTimeout(() => reconsider?.(), 32);
      };
      reconsider();
      const winner = await Promise.any([
        baked.then((shapes) => {
          if (shapes) return { asset: { shapes, digest } };
          startBuild();
          throw new Error("Baked console geometry unavailable");
        }),
        procedural.then((shapes) => {
          if (shapes) return { procedural: shapes };
          throw new Error("Procedural console geometry unavailable");
        }),
      ]).catch(() => undefined);
      if (winner) {
        source = "asset" in winner ? "baked" : "procedural";
        return { cache, ...winner };
      }
    } else {
      const shapes = await baked;
      if (shapes) {
        source = "baked";
        return { cache, asset: { shapes, digest } };
      }
    }
    if (cache) return { cache };
  } finally {
    startupCancel?.removeEventListener("abort", cancel);
    clearTimeout(storageWait);
    clearTimeout(downloadWait);
    clearTimeout(raceTimer);
    builder?.abort();
    controller.abort();
    if (import.meta.env.VITE_SCENE_HOOK) performance.mark("console-geometry-policy", {
      detail: {
        model, source: startupCancel?.aborted ? "cancelled" : source, received, size, savings: Math.round(savings ?? 0),
        importsMs: importsAt === undefined ? null : Math.round(importsAt - startedAt),
        budgetMs: deadline === undefined ? null : Math.round(deadline - startedAt),
        estimateMs: rate ? Math.round((size - received) / rate.bytesPerMs) : null,
        elapsedMs: Math.round(performance.now() - startedAt),
      },
    });
  }
}
