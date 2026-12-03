import type { ConsoleModel } from "../store/profile";
import type { ConsoleModelDefinition } from "./types";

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

export function loadedModel(model: ConsoleModel) {
  return loaded.get(model);
}

export function loadModel(model: ConsoleModel) {
  let promise = loading.get(model);
  if (!promise) {
    promise = loaders[model]().then((definition) => {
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
