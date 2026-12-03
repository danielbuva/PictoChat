import type { ConsoleModel } from "../store/profile";
import type { ConsoleModelDefinition } from "./types";
import { HAS_STORAGE, readCachedGeometry, readStartupGeometry, readSwitchGeometry } from "./models/geometryStorage";

const loaders = {
  lite: () => import("./models/DSLite").then(({ DSLite, LITE_STRAP_ATTACHMENT, LITE_CARTRIDGE_SLOTS }) => ({
    View: DSLite, strapAttachment: LITE_STRAP_ATTACHMENT, cartridgeSlots: LITE_CARTRIDGE_SLOTS,
  })),
  phat: () => import("./models/OriginalDS").then(({ definition }) => definition),
  dsi: () => import("./models/DSi").then(({ definition }) => definition),
  dsixl: () => import("./models/DSiXL").then(({ definition }) => definition),
} satisfies Record<ConsoleModel, () => Promise<ConsoleModelDefinition>>;

declare const __PREVIEW_GEOMETRY__: Partial<Record<ConsoleModel, string>>;
const previewAssets = typeof __PREVIEW_GEOMETRY__ === "object" ? __PREVIEW_GEOMETRY__ : {};
export interface AvailableModel {
  definition: ConsoleModelDefinition;
  preview?: Readonly<Record<string, unknown>>;
}
const loading = new Map<ConsoleModel, { first: Promise<void>; final: Promise<void> }>();
const available = new Map<ConsoleModel, AvailableModel>();
const stored = new Set<ConsoleModel>();

export function loadedModel(model: ConsoleModel) {
  return available.get(model);
}

export function loadModel(model: ConsoleModel, stageImports?: Promise<unknown>) {
  const existing = loading.get(model);
  if (existing) return existing;
  const code = loaders[model]();
  const importsReady = stageImports ? Promise.all([code, stageImports]).then(([definition]) => definition) : code;
  const memo = import("./models/persistentMemo");
  const controller = new AbortController();
  const digest = previewAssets[model];
  let onCacheMiss: (() => void) | undefined;
  const previewReady = new Promise<void>((resolve) => {
    if (!digest) return;
    onCacheMiss = async () => {
      try {
        const response = await fetch(`${import.meta.env.BASE_URL}assets/console-preview-${model}-${digest}.meshbin`, { signal: controller.signal });
        if (!response.ok) return;
        const bytes = await response.arrayBuffer();
        const [definition, { decodeBodyPreview }] = await Promise.all([importsReady, memo]);
        if (controller.signal.aborted) return;
        available.set(model, { definition, preview: decodeBodyPreview(bytes) });
        resolve();
      } catch {
        // A preview is optional. The original loading path keeps preparing the model.
      }
    };
  });
  // The fixed-camera tooling can hold this temporary view for a comparison still.
  const holdPreview = import.meta.env.VITE_SCENE_HOOK && digest && new URLSearchParams(location.search).has("holdPreview");
  if (holdPreview) onCacheMiss?.();
  const geometry = holdPreview ? new Promise<undefined>(() => {}) : stored.has(model) ? undefined
    : stageImports ? readStartupGeometry(model, importsReady, onCacheMiss) : readSwitchGeometry(model, onCacheMiss);
  const final = Promise.all([importsReady, geometry, memo]).then(([definition, result, { installModelGeometry }]) => {
    controller.abort();
    installModelGeometry(result);
    available.set(model, { definition });
  }, (error: unknown) => {
    controller.abort();
    loading.delete(model);
    throw error;
  });
  const task = { first: Promise.race([previewReady, final]), final };
  loading.set(model, task);
  return task;
}

/** Read saved shapes off the critical path. Missing models are fetched on selection. */
export async function prefetchStoredModels() {
  if (!HAS_STORAGE) return;
  const { installModelGeometry } = await import("./models/persistentMemo");
  for (const model of Object.keys(loaders) as ConsoleModel[]) {
    if (loading.has(model) || stored.has(model)) continue;
    await new Promise<void>((resolve) => {
      if (typeof requestIdleCallback === "function") requestIdleCallback(() => resolve(), { timeout: 3000 });
      else setTimeout(resolve, 200);
    });
    if (loading.has(model)) continue;
    const cache = await readCachedGeometry(model, AbortSignal.timeout(1500));
    if (cache?.hasModelGeometry && !loading.has(model) && installModelGeometry({ cache })) {
      stored.add(model);
    }
  }
}
