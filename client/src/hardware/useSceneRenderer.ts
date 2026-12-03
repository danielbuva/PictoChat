import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import { Group, type Material, type Mesh, type Object3D } from "three";
import { system } from "../os/System";
import type { ConsoleModel } from "../store/profile";
import { trackSceneChanges } from "./sceneChanges";
import type { ConsoleFrameLoop } from "./useConsoleFrameLoop";

/** Keep temporary materials alive until compilation finishes, even if the user switches models. */
function compilationScene(root: Object3D) {
  const group = new Group();
  const materials = new Map<Material, Material>();
  function cloneMaterial(material: Material) {
    if (!materials.has(material)) materials.set(material, material.clone());
    return materials.get(material)!;
  }
  root.traverseVisible((object) => {
    const mesh = object as Mesh;
    if (!mesh.isMesh) return;
    const copy = mesh.clone(false);
    copy.material = Array.isArray(mesh.material) ? mesh.material.map(cloneMaterial) : cloneMaterial(mesh.material);
    group.add(copy);
  });
  return { group, dispose: () => materials.forEach((material) => material.dispose()) };
}

export function useSceneRenderer(model: ConsoleModel, preview: boolean, group: RefObject<Group | null>, frame: ConsoleFrameLoop, onFirstDraw: (canvas: HTMLCanvasElement) => void) {
  const drawnModel = useRef<string | undefined>(undefined);
  const drawnPreview = useRef(false);
  const firstFinal = useRef(false);
  const compiling = useRef(new Map<string, { ready: boolean; dispose?: () => void }>());
  const mounted = useRef(true);
  const changes = useMemo(trackSceneChanges, []);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      for (const [key, entry] of compiling.current) {
        if (entry.ready) {
          entry.dispose?.();
          compiling.current.delete(key);
        }
      }
    };
  }, []);

  useFrame(({ gl, camera, scene }) => {
    let entry = compiling.current.get(model);
    const root = group.current?.children[0];
    if (!root) return;
    if (!entry) {
      const warmup = compilationScene(root);
      const pending = { ready: false, dispose: warmup.dispose };
      compiling.current.set(model, pending);
      const finish = () => {
        pending.ready = true;
        if (mounted.current) frame.invalidate();
        else pending.dispose();
      };
      // The scene supplies the real lights and reflection environment to the detached model.
      try {
        void gl.compileAsync(warmup.group, camera, scene).then(finish, finish);
      } catch {
        finish();
      }
      entry = pending;
    }
    if (!entry.ready) return;
    const moving = changes(gl, scene, camera);
    frame.moving = moving;
    if (!frame.dirty && !moving && system.activeAppId !== "game") return;
    if (drawnModel.current !== model) system.setDisplayedModel(model);
    frame.dirty = false;
    gl.render(scene, camera);
    const firstDraw = drawnModel.current === undefined;
    drawnModel.current = model;
    drawnPreview.current = preview;
    if (firstDraw || (!preview && !firstFinal.current)) onFirstDraw(gl.domElement);
    if (!preview) firstFinal.current = true;
    // The renderer now has live owners for the compiled programs.
    entry.dispose?.();
    entry.dispose = undefined;
  }, 1);

  return { drawnModel, drawnPreview, ready: () => compiling.current.get(model)?.ready === true };
}
