// The production build preloads the resolved dynamic imports from this module
// for returning 3D scenes. Keep the renderer and model entry points here.
function importSceneModules() {
  return {
    renderer: Promise.all([import("@react-three/fiber"), import("./Stage"), import("three")]),
    geometry: import("./loadModel"),
    adapter: import("../ui/ConsoleScene"),
  };
}

let sceneModules: ReturnType<typeof importSceneModules> | undefined;

export function loadSceneModules() {
  if (sceneModules) return sceneModules;
  const pending = importSceneModules();
  sceneModules = pending;
  // A speculative module request must not pin a failure before the scene starts.
  void Promise.all([pending.renderer, pending.geometry, pending.adapter]).catch(() => {
    if (sceneModules === pending) sceneModules = undefined;
  });
  return pending;
}
