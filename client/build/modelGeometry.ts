import { geometryModels, makeModelShapes } from "../src/hardware/models/modelGeometryParts";
import { compactPreviewPart } from "../src/hardware/models/previewGeometry";
import { packGeometryAsset } from "../src/hardware/models/geometryAsset";

async function bake(preview: boolean) {
  return await Promise.all(geometryModels.map(async (model) => {
    const shapes = await makeModelShapes(model, preview);
    if (preview) for (const [id, value] of Object.entries(shapes)) compactPreviewPart(id, value);
    return { model, preview, bytes: packGeometryAsset(shapes), parts: Object.keys(shapes) };
  }));
}

export const modelGeometryAssets = (await Promise.all([bake(false), bake(true)])).flat();
