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

const loading = new Map<ConsoleModel, Promise<ConsoleModelDefinition>>();
const loaded = new Map<ConsoleModel, ConsoleModelDefinition>();
const stored = new Set<ConsoleModel>();

export function loadedModel(model: ConsoleModel) {
  return loaded.get(model);
}

export function loadModel(model: ConsoleModel, stageImports?: Promise<unknown>) {
  let promise = loading.get(model);
  if (!promise) {
    const code = loaders[model]();
    const importsReady = stageImports ? Promise.all([code, stageImports]).then(([definition]) => definition) : code;
    let geometry;
    if (!stored.has(model)) {
      geometry = stageImports ? readStartupGeometry(model, importsReady) : readSwitchGeometry(model);
    }
    promise = Promise.all([importsReady, geometry, import("./models/persistentMemo")]).then(([definition, geometry, memo]) => {
      memo.installModelGeometry(geometry);
      loaded.set(model, definition);
      return definition;
    }, (error: unknown) => {
      loading.delete(model);
      throw error;
    });
    loading.set(model, promise);
  }
  return promise;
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
