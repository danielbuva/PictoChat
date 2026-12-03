import type { ConsoleModel } from "../../store/profile";
import { encode } from "./persistentMemo";

const partsByModel = {
  lite: async () => {
    const [{ liteShellPart }, { litePanPart, litePanDecalPart }] = await Promise.all([import("./DSLite"), import("./liteUnderside")]);
    return [liteShellPart, litePanPart, litePanDecalPart];
  },
  phat: async () => {
    const [{ shellPart, deckPart }, { originalLegendsPart }] = await Promise.all([import("./OriginalDS"), import("./originalDSUnderside")]);
    return [shellPart, deckPart, originalLegendsPart];
  },
  dsi: async () => {
    const [{ shellPart, deckPart }, { dsiPanPart }] = await Promise.all([import("./DSi"), import("./dsiUnderside")]);
    return [shellPart, deckPart, dsiPanPart];
  },
  dsixl: async () => {
    const [{ shellPart }, { dsiXLPanPart }] = await Promise.all([import("./DSiXL"), import("./dsiXLUnderside")]);
    return [shellPart, dsiXLPanPart];
  },
};
export const geometryModels = Object.keys(partsByModel) as ConsoleModel[];

export async function makeModelShapes(model: ConsoleModel, preview = false) {
  const parts = await partsByModel[model]();
  return Object.fromEntries(parts.map(({ id, create }) => {
    const value = encode(create(preview));
    if (!value) throw new Error(`Cannot serialize console geometry ${id}`);
    return [id, value];
  }));
}
