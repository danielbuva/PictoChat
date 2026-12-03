import { liteShellPart } from "../src/hardware/models/DSLite";
import { deckPart as originalDeck, shellPart as originalShell } from "../src/hardware/models/OriginalDS";
import { deckPart as dsiDeck, shellPart as dsiShell } from "../src/hardware/models/DSi";
import { shellPart as dsiXLShell } from "../src/hardware/models/DSiXL";
import { dsiPanPart } from "../src/hardware/models/dsiUnderside";
import { dsiXLPanPart } from "../src/hardware/models/dsiXLUnderside";
import { litePanPart, litePanDecalPart } from "../src/hardware/models/liteUnderside";
import { originalLegendsPart } from "../src/hardware/models/originalDSUnderside";
import { encode } from "../src/hardware/models/persistentMemo";
import { packGeometryAsset } from "../src/hardware/models/geometryAsset";

const partsByModel = {
  lite: [liteShellPart, litePanPart, litePanDecalPart],
  // The original DS tray's analytic curves also vary at the last bit across JS engines.
  phat: [originalShell, originalDeck, originalLegendsPart],
  dsi: [dsiShell, dsiDeck, dsiPanPart],
  dsixl: [dsiXLShell, dsiXLPanPart],
};

export function* modelGeometryAssets() {
  for (const [model, parts] of Object.entries(partsByModel)) {
    const shapes = Object.fromEntries(parts.map(({ id, create }) => {
      const stored = encode(create());
      if (!stored) throw new Error(`Cannot serialize console geometry ${id}`);
      return [id, stored];
    }));
    yield { model, bytes: packGeometryAsset(shapes), parts: Object.keys(shapes) };
  }
}
