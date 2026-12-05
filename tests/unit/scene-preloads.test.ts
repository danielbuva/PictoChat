import type { OutputBundle } from "rolldown";
import { expect, it } from "vitest";
import { sceneRuntimeChunks, validateSceneImportBoundary } from "../../client/build/scenePreloads";

const app = `
  async function prepareScene() { await loadSceneRenderer(); }
  const loadScene = () => prepareScene();
  const unrelated = () => import("./another-feature");
`;
const renderer = 'export const loadSceneRenderer = () => import("@react-three/fiber");';

it("requires literal scene imports and checks that the resolved graph contains new roots", () => {
  expect(() => validateSceneImportBoundary(app, renderer, ["fiber"])).not.toThrow();
  const more = `${renderer}\nexport const loadSceneLights = () => import("./lights");`;
  expect(() => validateSceneImportBoundary(app, more, ["fiber"])).toThrow(/Not all dynamic scene imports/);
  expect(() => validateSceneImportBoundary(app, more, ["fiber", "lights"])).not.toThrow();
  expect(() => validateSceneImportBoundary(app, 'export const loadSceneRenderer = (path: string) => import(path);', []))
    .toThrow(/literal dynamic imports/);
});

it("rejects imports that bypass the guarded scene loader", () => {
  const misplaced = app.replace("await loadSceneRenderer();", 'await import("./other-renderer");');
  expect(() => validateSceneImportBoundary(misplaced, renderer, ["fiber"])).toThrow(/prepareScene in hardware\/sceneImports/);
});

it("uses actual dynamic entry files and rejects missing or merely co-located modules", () => {
  const bundle = {
    "assets/index.js": { type: "chunk", isEntry: true, moduleIds: ["loader"], dynamicImports: ["assets/fiber.js", "assets/three.js"] },
    "assets/fiber.js": { type: "chunk", facadeModuleId: "fiber", moduleIds: ["fiber"] },
    "assets/three.js": { type: "chunk", facadeModuleId: null, moduleIds: ["three"] },
    "assets/unrelated.js": { type: "chunk", facadeModuleId: null, moduleIds: ["other"] },
  } as unknown as OutputBundle;
  expect(sceneRuntimeChunks(bundle, "loader", ["fiber", "three"])).toEqual(["assets/fiber.js", "assets/three.js"]);
  expect(() => sceneRuntimeChunks(bundle, "loader", ["fiber", "other"])).toThrow(/Missing the emitted dynamic scene chunk for other/);
});
