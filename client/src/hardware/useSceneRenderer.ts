import { useFrame, useThree } from "@react-three/fiber";
import { useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import { Group, type Camera, type Material, type Mesh, type Object3D, type Scene } from "three";
import { useGraphics } from "../graphics/store";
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

export function useSceneRenderer(
  model: ConsoleModel,
  quality: "final" | "low" | "preview",
  group: RefObject<Group | null>,
  frame: ConsoleFrameLoop,
  onFirstDraw: (canvas: HTMLCanvasElement) => void,
  onSelectedDraw: (detail: "low" | "final") => void,
  presentWarmFrame: boolean,
) {
  const drawnModel = useRef<ConsoleModel | undefined>(undefined);
  const drawnPreview = useRef(false);
  const firstPersistent = useRef(false);
  const lastQuality = useRef<typeof quality | undefined>(undefined);
  const gl = useThree((state) => state.gl);
  const getScene = useThree((state) => state.get);
  const warmed = useRef(new Set<ConsoleModel>());
  const drawnFinalBodies = useRef(new WeakSet<Object3D>());
  const compiling = useRef<{ root: Object3D; ready: boolean; dispose(): void }>(null);
  const positioned = useRef(false);
  const drawCommittedFrame = useRef(drawFrame);
  const changes = useMemo(trackSceneChanges, []);
  const discardWarmup = () => {
    // In-flight compilation keeps its clones alive until its own promise settles.
    if (compiling.current?.ready) compiling.current.dispose();
    compiling.current = null;
  };
  useLayoutEffect(() => {
    const lost = () => {
      discardWarmup();
      warmed.current.clear();
      drawnFinalBodies.current = new WeakSet();
      drawnModel.current = undefined;
      positioned.current = false;
    };
    const canvas = gl.domElement;
    canvas.addEventListener("webglcontextlost", lost);
    return () => {
      canvas.removeEventListener("webglcontextlost", lost);
      discardWarmup();
    };
  }, [gl]);

  function prepareShaders(root: Object3D, camera: Camera, scene: Scene) {
    const warmup = compilationScene(root);
    const pending = { root, ready: false, dispose: warmup.dispose };
    compiling.current = pending;
    const finish = () => {
      pending.ready = true;
      if (compiling.current !== pending) {
        pending.dispose();
        return;
      }
      frame.invalidate();
      // The warm console can present its first real frame as soon as its shaders
      // are ready. Keep the steady-state frame loop and subsequent swaps unchanged.
      if (presentWarmFrame && quality === "final" && positioned.current && !drawnModel.current) queueMicrotask(() => {
        if (!document.hidden && drawCommittedFrame.current === drawFrame &&
            compiling.current === pending && group.current === root) drawFrame(camera, scene);
      });
    };
    // The scene supplies the real lights and reflection environment to the detached model.
    try {
      void gl.compileAsync(warmup.group, camera, scene).then(finish, finish);
    } catch {
      finish();
    }
  }

  function drawFrame(camera: Camera, scene: Scene) {
    const root = group.current;
    if (!root || gl.getContext().isContextLost()) return;
    if (compiling.current && compiling.current.root !== root) discardWarmup();
    if (!warmed.current.has(model) && !compiling.current) prepareShaders(root, camera, scene);
    if (compiling.current && !compiling.current.ready) return;
    const moving = changes(gl, scene, camera, useGraphics.getState().effective.anisotropy);
    frame.moving = moving;
    if (!frame.dirty && !moving && system.activeAppId !== "game") return;
    const modelChanged = drawnModel.current !== model;
    const geometryChanged = modelChanged || lastQuality.current !== quality;
    if (modelChanged) system.setDisplayedModel(model);
    frame.dirty = false;
    gl.render(scene, camera);
    const firstDraw = drawnModel.current === undefined;
    drawnModel.current = model;
    drawnPreview.current = quality === "preview";
    lastQuality.current = quality;
    if (firstDraw || (!firstPersistent.current && quality !== "preview")) onFirstDraw(gl.domElement);
    if (quality !== "preview") {
      firstPersistent.current = true;
      if (geometryChanged) onSelectedDraw(quality);
      if (quality === "final") drawnFinalBodies.current.add(root);
    }
    // The renderer now has live owners for the compiled programs.
    if (compiling.current) {
      warmed.current.add(model);
      discardWarmup();
    }
  }
  useLayoutEffect(() => {
    drawCommittedFrame.current = drawFrame;
    if (!presentWarmFrame || quality !== "final") return;
    // Compile the returning model after the scene commits. Its first draw still
    // waits for the normal frame to position the camera and controls.
    let committed = true;
    queueMicrotask(() => {
      const root = group.current;
      if (!committed || document.hidden || !root || drawnModel.current || compiling.current ||
          gl.getContext().isContextLost()) return;
      const { camera, scene } = getScene();
      prepareShaders(root, camera, scene);
    });
    return () => { committed = false; };
  });
  useFrame(({ camera, scene }) => {
    positioned.current = true;
    drawFrame(camera, scene);
  }, 1);

  return { drawnModel, drawnPreview, drawnFinalBodies, ready: () => warmed.current.has(model) ||
    (!!group.current && compiling.current?.root === group.current && compiling.current.ready) };
}
