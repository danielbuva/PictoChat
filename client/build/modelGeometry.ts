import { geometryModels, makeModelShapes } from "../src/hardware/models/modelGeometryParts";
import { compactPreviewParts } from "../src/hardware/models/previewGeometry";
import { packGeometryAsset } from "../src/hardware/models/geometryAsset";
import { packFinalGeometry } from "./finalGeometry";
import { simplifyPreview } from "./previewGeometry";

async function bake(preview: boolean) {
  return await Promise.all(geometryModels.map(async (model) => {
    const shapes = await makeModelShapes(model, preview);
    if (preview) {
      await simplifyPreview(shapes);
      compactPreviewParts(shapes);
    }
    const bytes = preview ? packGeometryAsset(shapes) : packFinalGeometry(model, shapes);
    return { model, preview, bytes, parts: Object.keys(shapes) };
  }));
}

export const modelGeometryAssets = (await Promise.all([bake(false), bake(true)])).flat();
