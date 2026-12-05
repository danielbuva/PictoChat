import { useCameraLock } from "./cameraLock";
import { willLidOpen, type LidDrag } from "./lidGrab";
import { hasRoomLighting, useRoom, type Room } from "../environments/preference";
import { registerPhotoSource } from "../photography/source";
import { useGraphics } from "../graphics/store";
import type { Graphics } from "../graphics/policy";
import { Environment, Lightformer, OrbitControls } from "@react-three/drei";
import { flushSync, useFrame, useThree } from "@react-three/fiber";
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import * as THREE from "three";
import { SCREEN_H, SCREEN_W } from "@dualscreen/shared";
import { backlightIntensity, system } from "../os/System";
import { isDSiModel } from "../os/types";
import { getVolume, setVolume } from "../os/sound";
import { hardwareFeedback, primeHardwareAudio } from "./feedback";
import { attachTouchBridge, frontmostVisible, pointerRay } from "../input/touchBridge";
import { getNet } from "../apps/picturechat/session";
import { useStore, type Hardware } from "../store/profile";
import { consoleYaw } from "../orientation";
import { releasedLidAngle, tableOffset, type ClamshellDimensions } from "./models/dimensions";
import { BASE_BOTTOM, DEPTH, MAX_OPEN, R, W } from "./dims";
import { canvasTexture } from "./geometry";
import { disposeBodyPreview, setPersistentScope } from "./models/persistentMemo";
import { prefetchModelCode, prefetchStoredModels } from "./loadModel";
import { resolveShell } from "./palettes";
import type { ConsoleModelDefinition, ConsoleModelProps } from "./types";
import { ConsoleAccessories } from "./accessories/ConsoleAccessories";
import { useConsoleSway } from "./accessories/useConsoleSway";
import { computePlayPose } from "./playPose";
import { CartridgeShelf, type CartridgeShelfOptions } from "./cartridge/CartridgeShelf";
import { SCENE_PALETTES, useThemeMode, type ScenePalette } from "../ui/theme";
import { advanceLidSpring, cacheShadows, MOTION_EPSILON, staticTransform } from "./sceneMotion";
import { ModelBodies } from "./ModelBodies";
import { useSceneRenderer } from "./useSceneRenderer";
import { prepareOfflineConsole } from "../offline";
import { useConsoleFrameLoop } from "./useConsoleFrameLoop";
import { disposeModelMaterials } from "./models/modelMaterials";
import { posterLayout } from "./posterLayout";

export { FOV } from "./playPose";


const TABLE_Y = BASE_BOTTOM;

// These lights form the reflection map. Scene lighting and the page theme are separate.
const studioLights = (
  <>
    <Lightformer form="rect" intensity={2.4} position={[0, 14, 3]} rotation-x={Math.PI / 2} scale={[20, 8, 1]} />
    <Lightformer form="rect" intensity={1.4} position={[-13, 5, 5]} rotation-y={Math.PI / 2} scale={[12, 3, 1]} color="#fff2e2" />
    <Lightformer form="rect" intensity={0.9} position={[13, 4, -2]} rotation-y={-Math.PI / 2} scale={[9, 2.5, 1]} color="#e6efff" />
    <Lightformer form="rect" intensity={0.7} position={[0, 3, 16]} scale={[14, 2, 1]} />
    <Lightformer form="ring" intensity={0.5} position={[6, 9, 12]} scale={3} />
    {/* Broad, dim back softbox: gives the glossy faces a gentle reflected gradient. */}
    <Lightformer form="rect" intensity={0.55} position={[0, 10, -9]} rotation-x={Math.PI / 4} scale={[26, 7, 1]} color="#f4f0ea" />
  </>
);

const StudioEnvironment = memo(function StudioEnvironment({ invalidate, resolution, intensity = 0.75 }: { invalidate: () => void; resolution: number; intensity?: number }) {
  const canvas = useThree((state) => state.gl.domElement);
  const scene = useThree((state) => state.scene);
  const [capture, setCapture] = useState(0);
  useLayoutEffect(() => {
    // The existing cube render target loses its pixels with the WebGL context.
    const restore = () => flushSync(() => setCapture((value) => value + 1));
    canvas.addEventListener("webglcontextrestored", restore);
    return () => canvas.removeEventListener("webglcontextrestored", restore);
  }, [canvas]);
  useLayoutEffect(() => {
    // Drei captures this probe once. Adjust the existing scene uniform as the light changes.
    scene.environmentIntensity = intensity;
    invalidate();
  }, [scene, capture, resolution, intensity, invalidate]);
  return <Environment key={`${capture}-${resolution}`} resolution={resolution} environmentIntensity={intensity}>{studioLights}</Environment>;
});

export function useSystemSnapshot() {
  return useSyncExternalStore(
    (cb) => system.subscribe(cb),
    () => `${system.power}|${system.lidOpen}|${system.activeAppId}|${[...system.heldButtons].join(",")}`,
  );
}

/** Soft radial "table" that fades into the page background. */
function Table({ floor, palette }: { floor: number; palette: ScenePalette }) {
  const tex = useMemo(
    () =>
      canvasTexture(512, 512, (g) => {
        const gr = g.createRadialGradient(256, 256, 0, 256, 256, 256);
        gr.addColorStop(0, palette.tableCentre);
        gr.addColorStop(0.55, palette.tableMid);
        gr.addColorStop(1, palette.background);
        g.fillStyle = gr;
        g.fillRect(0, 0, 512, 512);
        if (!palette.grain) return;
        // A whisper of grain so the surface reads as a material, not a void.
        const img = g.getImageData(0, 0, 512, 512);
        const data = img.data;
        let s = 7;
        for (let i = 0; i < data.length; i += 4) {
          s = (s * 16807) % 2147483647;
          const n = ((s / 2147483647) - 0.5) * palette.grain;
          data[i] += n;
          data[i + 1] += n;
          data[i + 2] += n;
        }
        g.putImageData(img, 0, 0);
      }),
    [palette],
  );
  useEffect(() => () => tex.dispose(), [tex]);
  return (
    <mesh {...staticTransform} name="Console table" rotation={[-Math.PI / 2, 0, 0]} position={[0, floor, 2]} raycast={() => null}>
      <planeGeometry args={[90, 90]} />
      <meshBasicMaterial map={tex} toneMapped={false} />
    </mesh>
  );
}

/**
 * Grounding: a soft, static ambient-occlusion blob under the base (contact shadow) plus a
 * shadow-catcher that receives the key light's real shadow (the lid's shadow moves as it opens).
 * Cheaper and steadier than re-rendering the scene for a contact-shadow pass every frame.
 */
function GroundShadows({ dims, floor, palette, dynamic }: { dims?: ClamshellDimensions; floor: number; palette: ScenePalette; dynamic: boolean }) {
  const pad = 1.6;
  const width = dims?.width ?? W;
  const depth = dims?.depth ?? DEPTH;
  const radius = dims?.hingeRadius ?? R;
  const tex = useMemo(
    () =>
      canvasTexture(256, 160, (g) => {
        const sx = 256 / (width + pad * 2);
        const sy = 160 / (depth + pad * 2);
        g.filter = "blur(9px)";
        g.fillStyle = "rgba(30,24,16,0.55)";
        g.beginPath();
        g.roundRect(pad * sx, pad * sy, width * sx, depth * sy, 0.9 * sx);
        g.fill();
        g.filter = "blur(3px)";
        g.fillStyle = "rgba(20,16,10,0.5)";
        g.beginPath();
        g.roundRect((pad + 0.25) * sx, (pad + 0.2) * sy, (width - 0.5) * sx, (depth - 0.4) * sy, 0.7 * sx);
        g.fill();
      }),
    [width, depth],
  );
  useEffect(() => () => tex.dispose(), [tex]);
  return (
    <>
      <mesh {...staticTransform} name="Console ground contact" rotation={[-Math.PI / 2, 0, 0]} position={[0, floor + 0.003, depth / 2 - radius]} raycast={() => null} renderOrder={1}>
        <planeGeometry args={[width + pad * 2, depth + pad * 2]} />
        <meshBasicMaterial map={tex} transparent depthWrite={false} toneMapped={false} />
      </mesh>
      {dynamic && <mesh {...staticTransform} name="Console ground shadow" rotation={[-Math.PI / 2, 0, 0]} position={[0, floor + 0.006, 0]} receiveShadow raycast={() => null} renderOrder={1}>
        <planeGeometry args={[40, 40]} />
        <shadowMaterial transparent opacity={palette.shadowOpacity} color={palette.shadowColor} depthWrite={false} />
      </mesh>}
    </>
  );
}

/** The 3D scene: console, lighting, camera rig and the screen-input bridge. */
export function Stage({ lidOpen, onLidToggle, onFirstDraw, topTexture, bottomTexture, cartridgeShelf, viewKey = 0, hardware: hw, model, preview, detail, presentWarmFrame }: {
  /** Bumped by the Focus button: drop any manual camera move and glide back to the framed view. */
  viewKey?: number;
  lidOpen: boolean;
  onLidToggle(): void;
  onFirstDraw(canvas: HTMLCanvasElement, hardware: Hardware, quality: "preview" | Graphics["detail"]): void;
  presentWarmFrame: boolean;
  topTexture: THREE.CanvasTexture;
  bottomTexture: THREE.CanvasTexture;
  cartridgeShelf?: CartridgeShelfOptions;
  hardware: Hardware;
  model: ConsoleModelDefinition;
  preview?: Readonly<Record<string, unknown>>;
  detail: Graphics["detail"];
}) {
  useSystemSnapshot();
  const graphics = useGraphics((state) => state.effective);
  const quality = preview && detail === "final" ? "preview" : detail;
  setPersistentScope(hw.model);
  const orientation = useStore((s) => s.orientation);
  const indicatorBrightness = useStore((s) => backlightIntensity(s.settings.brightness));
  const yaw = consoleYaw(orientation);
  const [initialYaw] = useState(yaw);
  const [motionPreference] = useState(() => matchMedia("(prefers-reduced-motion: reduce)"));
  const palette = SCENE_PALETTES[useThemeMode()];
  const room = useRoom(s => s.room);
  const hasFloor = room !== "none";
  const daylight = useRoom(s => s.daylight);
  const attempt = useRoom(s => s.attempt);
  const [loadedRoom, setLoadedRoom] = useState<{ room: Room; module: typeof import("../environments/Desk") }>();
  useEffect(() => {
    if (!hasRoomLighting(room)) return;
    let active = true;
    const load = room === "desk" ? import("../environments/Desk") : import("../environments/Bedroom");
    void load.then(module => {
      if (active) setLoadedRoom({ room, module });
    }, () => { if (active) useRoom.setState({ failed: true }); });
    return () => { active = false; };
  }, [room, attempt]);
  const interior = loadedRoom?.room === room ? loadedRoom.module : undefined;
  const RoomView = interior?.default;
  const light = interior?.lighting[daylight];
  const { View, dims, strapAttachment, cartridgeSlots } = model;
  const shell = useMemo(() => resolveShell(hw.model, hw.shell), [hw.model, hw.shell]);
  const hasReset = hw.model === "dsi" || hw.model === "dsixl";
  const net = hasReset && system.activeAppId === "picturechat" ? getNet() : null;
  const wireless = useSyncExternalStore(
    (cb) => net?.on((event) => { if (event.t === "status") cb(); }) ?? (() => {}),
    () => net?.status === "online",
  );
  const activeBody = useRef<THREE.Group>(null);
  const modelGroup = useRef<THREE.Group>(null);
  const orientationGroup = useRef<THREE.Group>(null);
  const moveConsole = useConsoleSway();
  const maxOpening = dims?.maxAngle ?? THREE.MathUtils.radToDeg(MAX_OPEN);
  const lastModel = useRef({ model: hw.model, maxOpening });
  const swapTime = useRef(1);
  const atTable = dims ? tableOffset(dims) : 0;
  // Keep both shadow surfaces below the resting shell and the deeper Lite feet.
  const floor = TABLE_Y - (dims ? 0.012 : 0.07);
  const [releasedPose, setReleasedPose] = useState<{ model: Hardware["model"]; angle: number }>();
  const manualAngle = releasedPose?.model === hw.model ? releasedPose.angle : undefined;
  const poseDims = useMemo(() => dims && manualAngle !== undefined
    ? { ...dims, playAngle: manualAngle } : dims, [dims, manualAngle]);
  const flatterLid = orientation !== "normal";
  const normalOpening = poseDims ? poseDims.playAngle / poseDims.maxAngle : 1;
  const bottomRef = useRef<THREE.Mesh>(null);
  const controls = useRef<any>(null);
  const cartridgeGrab = useRef(false);
  const grabs = useRef(0);
  const selectPointer = useRef<number | undefined>(undefined);
  const { gl, camera, scene, size } = useThree();
  const frame = useConsoleFrameLoop();
  useLayoutEffect(() => { frame.invalidate(); });
  useEffect(() => {
    motionPreference.addEventListener("change", frame.request);
    return () => motionPreference.removeEventListener("change", frame.request);
  }, [frame, motionPreference]);
  const keyLight = useRef<THREE.DirectionalLight>(null);
  useLayoutEffect(() => graphics.shadows === "dynamic" ? cacheShadows(gl, scene, () => keyLight.current) : undefined, [gl, scene, graphics.shadows]);
  useLayoutEffect(() => () => disposeModelMaterials(gl), [gl]);
  const codePrefetch = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const { drawnModel, drawnPreview, drawnFinalBodies, ready: shadersReady } = useSceneRenderer(hw.model, quality, activeBody, frame, (canvas) => {
    onFirstDraw(canvas, hw, quality);
    clearTimeout(codePrefetch.current);
    if (quality === "final") codePrefetch.current = setTimeout(() => prefetchModelCode(useStore.getState().hardware.model), 3000);
  }, (detail) => prepareOfflineConsole(hw.model, detail), presentWarmFrame);
  useEffect(() => () => clearTimeout(codePrefetch.current), []);
  useEffect(() => () => disposeBodyPreview(preview), [preview]);
  // Once the console is up, read the other models' stored shapes for instant switching.
  useEffect(() => {
    const timer = setTimeout(() => void prefetchStoredModels(), 3000);
    return () => clearTimeout(timer);
  }, []);
  // Dev (or a build with VITE_SCENE_HOOK=1): lets scripts/model-views.mjs, load-profile.mjs
  // and scene-fingerprint.mjs frame and inspect the console.
  if (import.meta.env.DEV || import.meta.env.VITE_SCENE_HOOK) (window as any).__scene = {
    scene, camera, gl,
    get controls() { return controls.current; },
    get model() { return modelGroup.current; },
    get rendered() { return drawnModel.current === hw.model && quality !== "preview" && !drawnPreview.current; },
    get quality() { return quality; },
    get previewRendered() { return drawnModel.current === hw.model && quality === "preview" && drawnPreview.current; },
    get posterInsets() { return posterLayout(hw.model).insets; },
  };
  const lid = useRef(lidOpen ? (flatterLid ? 1 : normalOpening) : 0);
  const lidVel = useRef(0);
  const lidRest = useRef<{ model: Hardware["model"]; open: boolean } | null>(null);
  const drag = useRef<number | null>(null);
  const backlight = useRef(0);
  const [volume, setVol] = useState(getVolume);
  const latest = useRef({ lidOpen, onLidToggle });
  latest.current = { lidOpen, onLidToggle };

  // ---- framing ----------------------------------------------------------
  const [initialPose] = useState(() => computePlayPose(size.width, size.height, posterLayout(hw.model).insets, poseDims, flatterLid, lidOpen, orientation));
  const pose = useRef(initialPose);
  const [insetsKey, setInsetsKey] = useState(0);
  useEffect(() => {
    // Re-frame when the HUD wraps/reflows (fonts load, viewport changes).
    const ro = new ResizeObserver(() => setInsetsKey((k) => k + 1));
    for (const sel of [".hud", ".session", ".disclaimer"]) {
      const el = document.querySelector(sel);
      if (el) ro.observe(el);
    }
    return () => ro.disconnect();
  }, []);
  useLayoutEffect(() => {
    const { insets } = posterLayout(hw.model);
    const next = computePlayPose(size.width, size.height, insets, poseDims, flatterLid, lidOpen, orientation);
    pose.current = next;
    if (controls.current) controls.current.maxDistance = Math.max(60, next.distance * 1.4);
  }, [size.width, size.height, insetsKey, hw.model, poseDims, flatterLid, lidOpen, orientation]);
  useEffect(() => {
    if (!lidOpen) setReleasedPose(undefined);
  }, [lidOpen]);
  useLayoutEffect(() => {
    if (lastModel.current.model === hw.model) return;
    const angleRatio = lastModel.current.maxOpening / maxOpening;
    lid.current = Math.min(lid.current * angleRatio, 1);
    lidVel.current *= angleRatio;
    lastModel.current = { model: hw.model, maxOpening };
    swapTime.current = 0;
  }, [hw.model, maxOpening]);
  const snapped = useRef(false);
  const framingElapsed = useRef(0);
  // Manual camera gestures pause framing until Focus or a console orientation change.
  const userCamera = useRef(false);
  const touchOrbit = useRef(false);
  const canOrbit = () => grabs.current === 0 && !touchOrbit.current && !useCameraLock.getState().locked;
  const syncOrbit = () => { if (controls.current) controls.current.enabled = canOrbit(); };
  useEffect(() => {
    // Right and middle drags belong to the camera. R3F listens on the canvas's parent, so
    // stopping them at the canvas keeps them off the console's buttons, lid and switches
    // while OrbitControls (on the canvas itself) still gets them.
    const canvas = gl.domElement;
    const cameraOnly = (e: PointerEvent) => {
      if (e.pointerType === "mouse" && e.button > 0) e.stopPropagation();
    };
    canvas.addEventListener("pointerdown", cameraOnly);
    return () => canvas.removeEventListener("pointerdown", cameraOnly);
  }, [gl]);
  useEffect(() => twoFingerCamera(gl.domElement, camera, () => controls.current, (active) => {
    touchOrbit.current = active;
    if (active) userCamera.current = true;
    syncOrbit();
  }, () => useCameraLock.getState().locked, (first, event) => {
    if (selectPointer.current !== first || !system.awake || !system.heldButtons.has("SELECT") || !isDSiModel(system.displayedModel)) return false;
    const hit = frontmostVisible(pointerRay(gl.domElement, camera, event.clientX, event.clientY), scene);
    if (!hit) return false;
    const control = hit.userData.control;
    return (control === "volume-up" || control === "volume-down") && !!activeBody.current?.getObjectById(hit.id);
  }), [gl, camera, scene]);
  useLayoutEffect(() => {
    userCamera.current = false;
    framingElapsed.current = 0;
  }, [viewKey, hw.model, orientation]);
  useLayoutEffect(() => {
    function applyLock() {
      const ctl = controls.current;
      if (!ctl) return;
      syncOrbit();
      if (!useCameraLock.getState().locked) return;
      userCamera.current = true;
      // Clear the orbit damping while keeping the visible camera and target.
      const position = camera.position.clone();
      const target = ctl.target.clone();
      ctl.enableDamping = false;
      ctl.update();
      camera.position.copy(position);
      ctl.target.copy(target);
      ctl.update();
      camera.updateMatrixWorld();
      ctl.enableDamping = true;
    }
    applyLock();
    return useCameraLock.subscribe(applyLock);
  }, [camera]);
  useEffect(() => {
    const ctl = controls.current;
    if (!ctl) return;
    const moved = () => { userCamera.current = true; };
    ctl.addEventListener("start", moved);
    return () => ctl.removeEventListener("start", moved);
  }, []);
  const sph = useMemo(() => ({ cur: new THREE.Spherical(), goal: new THREE.Spherical(), off: new THREE.Vector3() }), []);

  const canvasPointers = useRef(new Set<number>());
  useEffect(() => {
    const canvas = gl.domElement;
    const active = canvasPointers.current;
    // Observe before the touch bridge consumes screen events in the capture phase.
    const down = (event: PointerEvent) => active.add(event.pointerId);
    const up = (event: PointerEvent) => active.delete(event.pointerId);
    const clear = () => active.clear();
    canvas.addEventListener("pointerdown", down, true);
    canvas.addEventListener("lostpointercapture", up, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    window.addEventListener("blur", clear);
    return () => {
      canvas.removeEventListener("pointerdown", down, true);
      canvas.removeEventListener("lostpointercapture", up, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
      window.removeEventListener("blur", clear);
      clear();
    };
  }, [gl]);

  useEffect(
    () =>
      attachTouchBridge({
        canvas: gl.domElement,
        camera: () => camera,
        screen: () => bottomRef.current,
        system,
        size: () => {
          const g = bottomRef.current?.geometry as THREE.PlaneGeometry | undefined;
          return { w: g?.parameters.width ?? 1, h: g?.parameters.height ?? 1 };
        },
      }),
    [gl, camera],
  );

  useLayoutEffect(() => registerPhotoSource(() => {
    if (!modelGroup.current || !controls.current || !(camera instanceof THREE.PerspectiveCamera)) return;
    return { gl, console: modelGroup.current, camera, target: controls.current.target, lcd: [topTexture, bottomTexture], environment: scene.environment };
  }), [gl, camera, scene, topTexture, bottomTexture]);

  useEffect(() => {
    // Extend the existing Playwright hook with projections of the actual LCD meshes.
    const debug = (window as any).__dualscreen;
    if (!debug) return;
    debug.projectScreens = (pixel = { x: SCREEN_W / 2, y: SCREEN_H / 2 }) => {
      const bottom = bottomRef.current;
      const top = modelGroup.current?.getObjectsByProperty("isMesh", true).find((object) =>
        ((object as THREE.Mesh).material as THREE.MeshBasicMaterial).map === topTexture,
      ) as THREE.Mesh | undefined;
      if (!top || !bottom) return null;
      const rect = gl.domElement.getBoundingClientRect();
      const project = (mesh: THREE.Mesh, u: number, v: number) => {
        const { width, height } = (mesh.geometry as THREE.PlaneGeometry).parameters;
        const local = new THREE.Vector3((u - 0.5) * width, (0.5 - v) * height, 0);
        const p = mesh.localToWorld(local).project(camera);
        return { x: rect.left + (p.x + 1) * rect.width / 2, y: rect.top + (1 - p.y) * rect.height / 2, z: p.z };
      };
      const corners = (mesh: THREE.Mesh) => [project(mesh, 0, 0), project(mesh, 1, 0), project(mesh, 1, 1), project(mesh, 0, 1)];
      return { top: corners(top), bottom: corners(bottom), touchPoint: project(bottom, pixel.x / SCREEN_W, pixel.y / SCREEN_H) };
    };
    return () => { delete debug.projectScreens; };
  }, [camera, gl, topTexture]);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const reducedMotion = motionPreference.matches;

    // The model can change while the same scene, touch bridge and system keep running.
    if (swapTime.current < 1 && (reducedMotion || shadersReady())) {
      swapTime.current = reducedMotion ? 1 : Math.min(1, swapTime.current + dt / 0.27);
    }
    const interacting = canvasPointers.current.size > 0 || cartridgeGrab.current;
    const oriented = orientationGroup.current;
    if (oriented && !interacting && oriented.rotation.y !== yaw) {
      oriented.rotation.y = reducedMotion || Math.abs(oriented.rotation.y - yaw) < 0.001
        ? yaw
        : THREE.MathUtils.damp(oriented.rotation.y, yaw, 9, dt);
    }

    // ---- lid: direct drag, else a slightly under-damped spring (tiny physical overshoot) ----
    const target = latest.current.lidOpen ? (flatterLid ? 1 : normalOpening) : 0;
    const grip = drag.current;
    if (grip !== null) {
      lid.current = reducedMotion || Math.abs(grip - lid.current) < 0.0003
        ? grip : THREE.MathUtils.damp(lid.current, grip, 45, dt);
      if (lid.current !== grip) frame.request();
    } else if (reducedMotion) {
      lid.current = target;
      lidVel.current = 0;
    } else advanceLidSpring(lid, lidVel, target, dims ? 1 : 1.015, rawDt);
    const rest = lidRest.current;
    if (rest) {
      if (rest.model !== hw.model || rest.open !== latest.current.lidOpen) lidRest.current = null;
      else if (grip === null && lid.current === target && lidVel.current === 0) {
        lidRest.current = null;
        hardwareFeedback(hw.model, "hinge");
      } else frame.request();
    }
    system.setLid(lid.current > 0.35);
    if (modelGroup.current) {
      moveConsole(modelGroup.current, controls.current, userCamera.current, lid.current,
        atTable + 0.82 * (1 - swapTime.current) ** 3, dims?.width ?? W, dims?.depth ?? DEPTH, dt, reducedMotion);
    }

    // ---- backlight: quick fade up on wake, slower fade to dark ----
    const light = system.backlight; // 0 when off/asleep, else the brightness level
    if (backlight.current !== light) {
      const remaining = light - backlight.current;
      backlight.current = Math.abs(remaining) < MOTION_EPSILON
        ? light
        : backlight.current + remaining * Math.min(1, dt * (remaining > 0 ? 9 : 5));
    }

    // Glide around the console to the framed pose after Focus.
    const ctl = controls.current;
    if (ctl && !userCamera.current && (!snapped.current || !interacting)) {
      const goal = pose.current;
      const tgt: THREE.Vector3 = ctl.target;
      const settled = tgt.distanceToSquared(goal.target) < MOTION_EPSILON ** 2 &&
        camera.position.distanceToSquared(goal.position) < MOTION_EPSILON ** 2;
      if (settled && snapped.current) return;
      if (!snapped.current || reducedMotion) {
        snapped.current = true;
        tgt.copy(goal.target);
        camera.position.copy(goal.position);
      } else {
        framingElapsed.current = Math.min(0.3, framingElapsed.current + dt);
        const easeIn = THREE.MathUtils.smoothstep(framingElapsed.current, 0, 0.3);
        const a = 1 - Math.exp(-dt * 6 * easeIn);
        tgt.lerp(goal.target, a);
        sph.cur.setFromVector3(sph.off.subVectors(camera.position, tgt));
        sph.goal.setFromVector3(sph.off.subVectors(goal.position, goal.target));
        let dTheta = sph.goal.theta - sph.cur.theta;
        if (dTheta > Math.PI) dTheta -= 2 * Math.PI;
        if (dTheta < -Math.PI) dTheta += 2 * Math.PI;
        sph.cur.theta += dTheta * a;
        sph.cur.phi += (sph.goal.phi - sph.cur.phi) * a;
        sph.cur.radius += (sph.goal.radius - sph.cur.radius) * a;
        camera.position.setFromSpherical(sph.cur).add(tgt);
      }
      camera.lookAt(tgt);
    }
  }, -0.5); // After orbit controls (-1), before the model and accessories read the pose.

  const onGrab = (active: boolean) => {
    if (active) primeHardwareAudio();
    grabs.current += active ? 1 : -1;
    syncOrbit();
  };

  const onVolume = (v: number) => {
    setVolume(v);
    setVol(getVolume());
  };

  const onLidDrag: LidDrag = (value, velocity) => {
    frame.request();
    if (velocity === undefined) {
      lidRest.current = null;
      drag.current = value;
      return;
    }
    drag.current = null;
    lidVel.current = velocity ?? 0;
    if (velocity === null) return;
    // Fling-aware decision: where would the lid be in ~0.15 s?
    const open = willLidOpen(value, velocity);
    lidRest.current = { model: hw.model, open };
    if (open && dims) setReleasedPose({ model: hw.model, angle: releasedLidAngle(dims, value) });
    if (open !== latest.current.lidOpen) latest.current.onLidToggle();
  };

  return (
    <>
      <color attach="background" args={[light?.background ?? palette.background]} />
      <hemisphereLight args={[light?.sky ?? palette.sky, light?.bounce ?? palette.ground, light?.ambient ?? 0.55]} />
      <directionalLight
        ref={keyLight}
        position={[5, 16, 9]}
        intensity={light?.intensity ?? 1.9}
        color={light?.key ?? "#fff6ec"}
        castShadow={graphics.shadows === "dynamic"}
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.025}
        shadow-camera-left={-11}
        shadow-camera-right={11}
        shadow-camera-top={11}
        shadow-camera-bottom={-11}
        shadow-camera-near={2}
        shadow-camera-far={45}
      />
      <directionalLight position={[-9, 7, 3]} intensity={light?.fillIntensity ?? 0.45} color={light?.fill ?? "#e8efff"} />
      <directionalLight position={[0, 6, -12]} intensity={light?.rim ?? 0.5} />
      <StudioEnvironment invalidate={frame.invalidate} resolution={graphics.reflections} intensity={light?.reflections} />
      {RoomView ? <RoomView low={graphics.detail === "low"} anisotropy={graphics.anisotropy} floor={floor} /> : hasFloor && <Table floor={floor} palette={palette} />}
      <group ref={orientationGroup} rotation-y={initialYaw}>
        <group ref={modelGroup} position={[0, atTable, 0]}>
          <ModelBodies retain={detail === "final"} activeRoot={activeBody} id={hw.model} View={View} preview={preview}
            drawnFinalBodies={drawnFinalBodies}
            controls={{
              topTexture, bottomTexture, lid, backlight, bottomScreenRef: bottomRef,
              powered: system.power !== "off", asleep: system.power === "sleep",
              held: system.heldButtons, onButton: (b, down, gesture, pointerId) => {
                if (b === "SELECT") selectPointer.current = down ? pointerId : undefined;
                if (down && gesture !== "roll") hardwareFeedback(hw.model, "button");
                system.button(b, down, undefined, gesture === "cancel");
              },
              onPower: () => { hardwareFeedback(hw.model, "power"); system.togglePower(); },
              onReset: () => {
                if (system.awake && !system.shuttingDownNow) { hardwareFeedback(hw.model, "power"); system.transition("menu"); }
              },
              onStylusRest: () => hardwareFeedback(hw.model, "stylus"),
              onLidDrag, onLidTap: () => onLidDrag(normalOpening, 0),
              onGrab, requestMotion: frame.request, volume, wireless, indicatorBrightness, onVolume,
              onVolumeStep: (delta) => {
                if (!system.adjustBrightnessWithSelect(Math.sign(delta))) onVolume(getVolume() + delta);
              }, colors: shell,
            }} />
          <ConsoleAccessories consoleRef={modelGroup} attachment={strapAttachment} hardware={hw} dims={dims} lid={lid} tableY={TABLE_Y} motionPreference={motionPreference} />
        </group>
        {hasFloor && graphics.shadows !== "off" && <GroundShadows dims={dims} floor={floor} palette={palette} dynamic={graphics.shadows === "dynamic"} />}
      </group>
      {cartridgeShelf && (
        <CartridgeShelf {...cartridgeShelf} consoleRef={modelGroup} slot={cartridgeSlots.ds}
          consoleWidth={dims?.width ?? W} tableY={TABLE_Y} powered={system.power !== "off"}
          onInsert={id => { hardwareFeedback(hw.model, "cartridge"); cartridgeShelf.onInsert?.(id); }}
          onMotion={frame.request}
          onGrab={(active) => {
            if (active) primeHardwareAudio();
            cartridgeGrab.current = active;
            onGrab(active);
          }} />
      )}
      <OrbitControls
        ref={controls}
        onChange={frame.request}
        makeDefault
        // On the canvas itself (drei's default is its parent), so the right/middle-button filter
        // above can keep those drags from R3F's handlers without hiding them from the camera.
        domElement={gl.domElement}
        enabled={canOrbit()}
        // Right-drag pans. Left-drag and middle-drag orbit unless hardware owns the pointer.
        mouseButtons={{ LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.ROTATE, RIGHT: THREE.MOUSE.PAN }}
        touches={{ ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN }}
        screenSpacePanning
        enableDamping
        dampingFactor={0.12}
        minDistance={12}
        maxPolarAngle={hasFloor ? Math.PI * 0.49 : Math.PI - 0.05}
        target={initialPose.target}
      />
    </>
  );
}

/**
 * Two fingers move the unlocked camera on a touch screen: drag to orbit,
 * pinch to zoom. On a tablet the console fills the view, so the first finger almost always
 * lands on the lid, a button or the touch screen; the second finger cancels whatever the first
 * one started and takes over. Registered in the capture phase before the touch bridge, so the
 * gesture's events never reach the screen or the console's controls. The DSi brightness
 * chord keeps both contacts on their hardware controls.
 */
function twoFingerCamera(
  canvas: HTMLCanvasElement,
  camera: THREE.Camera,
  controls: () => any,
  orbiting: (active: boolean) => void,
  locked: () => boolean,
  brightnessChord: (firstPointer: number, second: PointerEvent) => boolean,
) {
  const down = new Map<number, { x: number; y: number }>();
  /** Fingers of a gesture still on the glass; their events are ours until they lift. */
  const spent = new Set<number>();
  let gesture: { cx: number; cy: number; dist: number } | null = null;
  const sph = new THREE.Spherical();
  const off = new THREE.Vector3();

  const measure = () => {
    const [a, b] = [...down.values()];
    return { cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
  };

  const onDown = (e: PointerEvent) => {
    if (e.pointerType !== "touch" || !e.isTrusted || locked()) return;
    if (gesture || spent.size || down.size >= 2) {
      e.stopImmediatePropagation();
      spent.add(e.pointerId);
      return;
    }
    const [first] = down.keys();
    down.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (first === undefined) return;
    if (brightnessChord(first, e)) return;
    // Second finger: cancel the first finger's grab, screen stroke or button press.
    e.stopImmediatePropagation();
    e.preventDefault();
    for (const id of down.keys()) spent.add(id);
    canvas.dispatchEvent(new PointerEvent("pointercancel", { pointerId: first, pointerType: "touch", bubbles: true }));
    gesture = measure();
    orbiting(true);
  };

  const onPointerMove = (e: PointerEvent) => {
    if (!e.isTrusted) return;
    if (down.has(e.pointerId)) down.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!spent.has(e.pointerId)) return;
    e.stopImmediatePropagation();
    if (!gesture || down.size < 2 || locked()) return;
    const now = measure();
    const ctl = controls();
    const target: THREE.Vector3 = ctl?.target ?? new THREE.Vector3();
    const h = canvas.clientHeight || 1;
    sph.setFromVector3(off.subVectors(camera.position, target));
    sph.theta -= (2 * Math.PI * (now.cx - gesture.cx)) / h;
    sph.phi = THREE.MathUtils.clamp(sph.phi - (2 * Math.PI * (now.cy - gesture.cy)) / h, 0.05, ctl?.maxPolarAngle ?? Math.PI * 0.49);
    sph.radius = THREE.MathUtils.clamp((sph.radius * gesture.dist) / now.dist, ctl?.minDistance ?? 12, ctl?.maxDistance ?? 80);
    camera.position.setFromSpherical(sph).add(target);
    camera.lookAt(target);
    gesture = now;
  };

  const onUp = (e: PointerEvent) => {
    if (!e.isTrusted) return;
    down.delete(e.pointerId);
    if (!spent.has(e.pointerId)) return;
    e.stopImmediatePropagation();
    spent.delete(e.pointerId);
    if (gesture) {
      gesture = null;
      orbiting(false);
    }
  };

  const blur = () => {
    down.clear();
    spent.clear();
    if (gesture) {
      gesture = null;
      orbiting(false);
    }
  };
  const opts = { capture: true };
  window.addEventListener("blur", blur);
  canvas.addEventListener("pointerdown", onDown, opts);
  canvas.addEventListener("pointermove", onPointerMove, opts);
  canvas.addEventListener("pointerup", onUp, opts);
  canvas.addEventListener("pointercancel", onUp, opts);
  return () => {
    window.removeEventListener("blur", blur);
    canvas.removeEventListener("pointerdown", onDown, opts);
    canvas.removeEventListener("pointermove", onPointerMove, opts);
    canvas.removeEventListener("pointerup", onUp, opts);
    canvas.removeEventListener("pointercancel", onUp, opts);
  };
}
