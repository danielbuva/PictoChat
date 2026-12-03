import { Environment, Lightformer, OrbitControls, PerformanceMonitor } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import * as THREE from "three";
import { SCREEN_H, SCREEN_W } from "@pictochat/shared";
import { system } from "../os/System";
import { getVolume, setVolume } from "../os/sound";
import { attachTouchBridge } from "../input/touchBridge";
import { pollGamepads } from "../input/keyboard";
import { getNet } from "../apps/pictochat/session";
import { useStore, type ConsoleModel } from "../store/profile";
import { consoleYaw } from "../orientation";
import { DSLite, LITE_CARTRIDGE_SLOTS, LITE_STRAP_ATTACHMENT } from "./models/DSLite";
import {
  DSi, DSiXL, OriginalDS,
  DS_CARTRIDGE_SLOTS, DSI_CARTRIDGE_SLOTS, DSI_XL_CARTRIDGE_SLOTS,
  DS_STRAP_ATTACHMENT, DSI_STRAP_ATTACHMENT, DSI_XL_STRAP_ATTACHMENT,
} from "./models/Handheld";
import { DS_DIMENSIONS, DSI_DIMENSIONS, DSI_XL_DIMENSIONS, tableOffset, type ClamshellDimensions } from "./models/dimensions";
import { BASE_BOTTOM, DEPTH, MAX_OPEN, R, W } from "./dims";
import { canvasTexture } from "./geometry";
import { prefetchPersistent, setPersistentScope } from "./models/persistentMemo";
import { DEFAULT_SHELL, MODEL_SHELLS } from "./palettes";
import type { ConsoleModelDefinition, ConsoleModelProps } from "./types";
import { ConsoleAccessories } from "./accessories/ConsoleAccessories";
import { useConsoleSway } from "./accessories/useConsoleSway";
import { computePlayPose } from "./playPose";
import { CartridgeShelf, type CartridgeShelfOptions } from "./cartridge/CartridgeShelf";
import { SCENE_PALETTES, useThemeMode, type ScenePalette } from "../ui/theme";
import { cacheShadows, MOTION_EPSILON, staticTransform } from "./sceneMotion";

export { FOV } from "./playPose";

export type CameraMode = "play" | "inspect";

const TABLE_Y = BASE_BOTTOM;
const MODELS: Record<ConsoleModel, ConsoleModelDefinition> = {
  lite: { View: DSLite, strapAttachment: LITE_STRAP_ATTACHMENT, cartridgeSlots: LITE_CARTRIDGE_SLOTS },
  phat: { View: OriginalDS, dims: DS_DIMENSIONS, strapAttachment: DS_STRAP_ATTACHMENT, cartridgeSlots: DS_CARTRIDGE_SLOTS },
  dsi: { View: DSi, dims: DSI_DIMENSIONS, strapAttachment: DSI_STRAP_ATTACHMENT, cartridgeSlots: DSI_CARTRIDGE_SLOTS },
  dsixl: { View: DSiXL, dims: DSI_XL_DIMENSIONS, strapAttachment: DSI_XL_STRAP_ATTACHMENT, cartridgeSlots: DSI_XL_CARTRIDGE_SLOTS },
};

export function useSystemSnapshot() {
  return useSyncExternalStore(
    (cb) => system.subscribe(cb),
    () => `${system.power}|${system.lidOpen}|${system.activeAppId}|${[...system.heldButtons].join(",")}`,
  );
}

/** Pixels the HUD occupies at the top / bottom edge, so the console is framed in the free area. */
function hudInsets() {
  const h = window.innerHeight;
  let top = 12;
  let bottom = 20;
  for (const sel of [".hud", ".session", ".disclaimer"]) {
    const el = document.querySelector(sel);
    if (!el) continue;
    const r = el.getBoundingClientRect();
    if (r.height === 0) continue;
    if (r.top + r.height / 2 < h / 2) top = Math.max(top, r.bottom);
    else bottom = Math.max(bottom, h - r.top);
  }
  return { top: top + 10, bottom: bottom + 8, side: 14 };
}

const pinnedPrograms = new WeakSet<object>();

/**
 * Keeps every compiled shader program for the rest of the page's life. three frees a
 * program once no material uses it, so switching console models threw away and then
 * recompiled the same physical/standard shaders each time. A few dozen programs is
 * a small price for instant switches; nothing about how they render changes.
 */
function useKeepShaderPrograms() {
  const gl = useThree((s) => s.gl);
  const seen = useRef(0);
  useFrame(() => {
    const programs = gl.info.programs as unknown as { usedTimes: number }[] | null;
    if (!programs || programs.length === seen.current) return;
    seen.current = programs.length;
    for (const program of programs) {
      if (pinnedPrograms.has(program)) continue;
      pinnedPrograms.add(program);
      program.usedTimes++;
    }
  });
}

/** Soft radial "table" that fades into the page background. */
function Table({ palette }: { palette: ScenePalette }) {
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
    <mesh {...staticTransform} name="Console table" rotation={[-Math.PI / 2, 0, 0]} position={[0, TABLE_Y - 0.002, 2]} raycast={() => null}>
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
function GroundShadows({ dims, palette }: { dims?: ClamshellDimensions; palette: ScenePalette }) {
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
      <mesh {...staticTransform} name="Console ground contact" rotation={[-Math.PI / 2, 0, 0]} position={[0, TABLE_Y + 0.003, depth / 2 - radius]} raycast={() => null} renderOrder={1}>
        <planeGeometry args={[width + pad * 2, depth + pad * 2]} />
        <meshBasicMaterial map={tex} transparent depthWrite={false} toneMapped={false} />
      </mesh>
      <mesh {...staticTransform} name="Console ground shadow" rotation={[-Math.PI / 2, 0, 0]} position={[0, TABLE_Y + 0.006, 0]} receiveShadow raycast={() => null} renderOrder={1}>
        <planeGeometry args={[40, 40]} />
        <shadowMaterial transparent opacity={palette.shadowOpacity} color={palette.shadowColor} depthWrite={false} />
      </mesh>
    </>
  );
}

/** The 3D scene: console, lighting, camera rig and the screen-input bridge. */
export function Stage({ mode, lidOpen, onLidToggle, topTexture, bottomTexture, cartridgeShelf, viewKey = 0 }: {
  mode: CameraMode;
  /** Bumped by the Play button: drop any manual camera move and glide back to the framed view. */
  viewKey?: number;
  lidOpen: boolean;
  onLidToggle(): void;
  topTexture: THREE.CanvasTexture;
  bottomTexture: THREE.CanvasTexture;
  cartridgeShelf?: CartridgeShelfOptions;
}) {
  useSystemSnapshot();
  const hw = useStore((s) => s.hardware);
  setPersistentScope(hw.model);
  const orientation = useStore((s) => s.orientation);
  const yaw = consoleYaw(orientation);
  const [initialYaw] = useState(yaw);
  const [motionPreference] = useState(() => matchMedia("(prefers-reduced-motion: reduce)"));
  const palette = SCENE_PALETTES[useThemeMode()];
  const { View, dims, strapAttachment, cartridgeSlots } = MODELS[hw.model];
  const palettes = MODEL_SHELLS[hw.model];
  const shell = palettes[hw.shell] ?? palettes[DEFAULT_SHELL[hw.model]];
  const hasReset = hw.model === "dsi" || hw.model === "dsixl";
  const net = hasReset && system.activeAppId === "pictochat" ? getNet() : null;
  const wireless = useSyncExternalStore(
    (cb) => net?.on((event) => { if (event.t === "status") cb(); }) ?? (() => {}),
    () => net?.status === "online",
  );
  const modelGroup = useRef<THREE.Group>(null);
  const orientationGroup = useRef<THREE.Group>(null);
  const moveConsole = useConsoleSway();
  const maxOpening = dims?.maxAngle ?? THREE.MathUtils.radToDeg(MAX_OPEN);
  const lastModel = useRef({ model: hw.model, maxOpening });
  const swapTime = useRef(1);
  const atTable = dims ? tableOffset(dims) : 0;
  const [flatLid, setFlatLid] = useState(false);
  const flatterLid = flatLid || orientation !== "normal";
  const normalOpening = dims ? dims.playAngle / dims.maxAngle : 1;
  const bottomRef = useRef<THREE.Mesh>(null);
  const controls = useRef<any>(null);
  const cartridgeGrab = useRef(false);
  const { gl, camera, scene, size } = useThree();
  const keyLight = useRef<THREE.DirectionalLight>(null);
  useLayoutEffect(() => cacheShadows(gl, scene, () => keyLight.current), [gl, scene]);
  useKeepShaderPrograms();
  // Once the console is up, read the other models' stored shapes for instant switching.
  useEffect(() => {
    const timer = setTimeout(() => void prefetchPersistent(Object.keys(DEFAULT_SHELL)), 3000);
    return () => clearTimeout(timer);
  }, []);
  const setDpr = useThree((s) => s.setDpr);
  // Dev (or a build with VITE_SCENE_HOOK=1): lets scripts/model-views.mjs, load-profile.mjs
  // and scene-fingerprint.mjs frame and inspect the console.
  if (import.meta.env.DEV || import.meta.env.VITE_SCENE_HOOK) (window as any).__scene = { scene, camera, gl, get controls() { return controls.current; }, get model() { return modelGroup.current; } };
  const lid = useRef(lidOpen ? (flatterLid ? 1 : normalOpening) : 0);
  const lidVel = useRef(0);
  const drag = useRef<{ active: boolean; value: number }>({ active: false, value: 0 });
  const backlight = useRef(0);
  const [volume, setVol] = useState(getVolume);
  const latest = useRef({ lidOpen, mode, onLidToggle });
  latest.current = { lidOpen, mode, onLidToggle };

  // ---- framing ----------------------------------------------------------
  const [initialPose] = useState(() => computePlayPose(size.width, size.height, hudInsets(), dims, flatterLid, lidOpen, orientation));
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
    const next = computePlayPose(size.width, size.height, hudInsets(), dims, flatterLid, lidOpen, orientation);
    pose.current = next;
    if (controls.current) controls.current.maxDistance = Math.max(60, next.distance * 1.4);
  }, [size.width, size.height, insetsKey, dims, flatterLid, lidOpen, orientation]);
  useEffect(() => {
    if (!lidOpen) setFlatLid(false);
  }, [lidOpen]);
  useLayoutEffect(() => {
    if (lastModel.current.model === hw.model) return;
    const angleRatio = lastModel.current.maxOpening / maxOpening;
    lid.current = Math.min(lid.current * angleRatio, 1);
    lidVel.current *= angleRatio;
    lastModel.current = { model: hw.model, maxOpening };
    swapTime.current = motionPreference.matches ? 1 : 0;
  }, [hw.model, maxOpening, motionPreference]);
  const snapped = useRef(false);
  // Set once the player moves the camera themselves (right-drag, pan, wheel); play mode then stops framing.
  const userCamera = useRef(false);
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
  useEffect(() => twoFingerCamera(gl.domElement, camera, () => controls.current, () => {
    userCamera.current = true;
  }, () => !cartridgeGrab.current), [gl, camera]);
  useLayoutEffect(() => {
    userCamera.current = false;
  }, [viewKey, hw.model, orientation]);
  useEffect(() => {
    const ctl = controls.current;
    if (!ctl) return;
    const moved = () => { userCamera.current = true; };
    ctl.addEventListener("start", moved);
    return () => ctl.removeEventListener("start", moved);
  }, []);
  const sph = useMemo(() => ({ cur: new THREE.Spherical(), goal: new THREE.Spherical(), off: new THREE.Vector3() }), []);

  const maxDpr = Math.min(2, typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1);
  const dpr = useRef(maxDpr);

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

  useEffect(() => {
    // Extend the existing Playwright hook with projections of the actual LCD meshes.
    const debug = (window as any).__pictochat;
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

  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const reducedMotion = motionPreference.matches;
    pollGamepads(system);
    system.frame(dt, state.clock.elapsedTime * 1000);

    // The model can change while the same scene, touch bridge and system keep running.
    if (swapTime.current < 1) swapTime.current = Math.min(1, swapTime.current + dt / 0.27);
    const interacting = canvasPointers.current.size > 0 || cartridgeGrab.current;
    const oriented = orientationGroup.current;
    if (oriented && !interacting && oriented.rotation.y !== yaw) {
      oriented.rotation.y = reducedMotion || Math.abs(oriented.rotation.y - yaw) < 0.001
        ? yaw
        : THREE.MathUtils.damp(oriented.rotation.y, yaw, 9, dt);
    }

    // ---- lid: direct drag, else a slightly under-damped spring (tiny physical overshoot) ----
    if (drag.current.active) {
      const v = drag.current.value;
      lidVel.current = THREE.MathUtils.lerp(lidVel.current, (v - lid.current) / Math.max(dt, 1e-3), 0.5);
      lid.current = v;
    } else {
      const k = 70;
      const c = 2 * Math.sqrt(k) * 0.82;
      const target = latest.current.lidOpen ? (flatterLid ? 1 : normalOpening) : 0;
      const limit = dims ? 1 : 1.015;
      if (reducedMotion || (Math.abs(target - lid.current) < MOTION_EPSILON && Math.abs(lidVel.current) < MOTION_EPSILON)) {
        lid.current = target;
        lidVel.current = 0;
      } else {
        lidVel.current += (k * (target - lid.current) - c * lidVel.current) * dt;
        lid.current = THREE.MathUtils.clamp(lid.current + lidVel.current * dt, 0, limit);
      }
      if ((lid.current === 0 && lidVel.current < 0) || (lid.current >= limit && lidVel.current > 0)) lidVel.current = 0;
    }
    system.setLid(lid.current > 0.35);
    if (modelGroup.current) {
      moveConsole(modelGroup.current, controls.current, mode === "inspect", lid.current,
        atTable + 0.82 * (1 - swapTime.current) ** 3, dims?.width ?? W, dims?.depth ?? DEPTH, dt);
    }

    // ---- backlight: quick fade up on wake, slower fade to dark ----
    const light = system.backlight; // 0 when off/asleep, else the brightness level
    if (backlight.current !== light) {
      const remaining = light - backlight.current;
      backlight.current = Math.abs(remaining) < MOTION_EPSILON
        ? light
        : backlight.current + remaining * Math.min(1, dt * (remaining > 0 ? 9 : 5));
    }

    // ---- camera: in play mode, glide to the framed pose (spherical, so it never cuts through the console) ----
    const ctl = controls.current;
    if (ctl && latest.current.mode === "play" && !userCamera.current && (!snapped.current || !interacting)) {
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
        const a = 1 - Math.exp(-dt * 5);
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
    if (controls.current) controls.current.enabled = !active && !cartridgeGrab.current;
  };

  const onVolume = (v: number) => {
    setVolume(v);
    setVol(getVolume());
  };

  const onLidDrag: NonNullable<ConsoleModelProps["onLidDrag"]> = (phase, value) => {
    if (phase === "start" || phase === "move") {
      drag.current = { active: true, value };
      return;
    }
    drag.current.active = false;
    if (phase === "cancel") return;
    // Fling-aware decision: where would the lid be in ~0.15 s?
    const open = value + lidVel.current * 0.15 > 0.5;
    if (dims) setFlatLid(open && value > (normalOpening + 1) / 2);
    if (open !== latest.current.lidOpen) latest.current.onLidToggle();
  };

  return (
    <>
      <color attach="background" args={[palette.background]} />
      <PerformanceMonitor
        bounds={(refresh) => (refresh > 90 ? [55, 85] : [40, 55])}
        onDecline={() => {
          dpr.current = Math.max(1, dpr.current - 0.5);
          setDpr(dpr.current);
        }}
        onIncline={() => {
          dpr.current = Math.min(maxDpr, dpr.current + 0.5);
          setDpr(dpr.current);
        }}
        flipflops={4}
        onFallback={() => setDpr(1)}
      />
      <hemisphereLight args={[palette.sky, palette.ground, 0.55]} />
      <directionalLight
        ref={keyLight}
        position={[5, 16, 9]}
        intensity={1.9}
        color="#fff6ec"
        castShadow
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
      <directionalLight position={[-9, 7, 3]} intensity={0.45} color="#e8efff" />
      <directionalLight position={[0, 6, -12]} intensity={0.5} />
      {/* Procedural studio environment: soft overhead box + window strips. No network fetch. */}
      <Environment resolution={256} environmentIntensity={0.75}>
        <Lightformer form="rect" intensity={2.4} position={[0, 14, 3]} rotation-x={Math.PI / 2} scale={[20, 8, 1]} />
        <Lightformer form="rect" intensity={1.4} position={[-13, 5, 5]} rotation-y={Math.PI / 2} scale={[12, 3, 1]} color="#fff2e2" />
        <Lightformer form="rect" intensity={0.9} position={[13, 4, -2]} rotation-y={-Math.PI / 2} scale={[9, 2.5, 1]} color="#e6efff" />
        <Lightformer form="rect" intensity={0.7} position={[0, 3, 16]} scale={[14, 2, 1]} />
        <Lightformer form="ring" intensity={0.5} position={[6, 9, 12]} scale={3} />
        {/* Broad, dim back softbox: gives the glossy faces a gentle reflected gradient. */}
        <Lightformer form="rect" intensity={0.55} position={[0, 10, -9]} rotation-x={Math.PI / 4} scale={[26, 7, 1]} color="#f4f0ea" />
      </Environment>
      <Table palette={palette} />
      <group ref={orientationGroup} rotation-y={initialYaw}>
        <group ref={modelGroup} position={[0, atTable, 0]}>
          <View key={hw.model}
            topTexture={topTexture}
            bottomTexture={bottomTexture}
            lid={lid}
            powered={system.power !== "off"}
            asleep={system.power === "sleep"}
            backlight={backlight}
            bottomScreenRef={bottomRef}
            held={system.heldButtons}
            onButton={(b, d) => system.button(b, d)}
            onPower={() => system.togglePower()}
            onReset={() => {
              if (system.awake && !system.shuttingDownNow) system.transition("menu");
            }}
            onLidToggle={onLidToggle}
            onLidDrag={onLidDrag}
            onGrab={onGrab}
            volume={volume}
            wireless={wireless}
            onVolume={onVolume}
            onVolumeStep={(delta) => onVolume(getVolume() + delta)}
            colors={shell}
          />
          <ConsoleAccessories consoleRef={modelGroup} attachment={strapAttachment} hardware={hw} dims={dims} lid={lid} tableY={TABLE_Y} />
        </group>
        <GroundShadows dims={dims} palette={palette} />
      </group>
      {cartridgeShelf && (
        <CartridgeShelf {...cartridgeShelf} consoleRef={modelGroup} slot={cartridgeSlots.ds}
          consoleWidth={dims?.width ?? W} tableY={TABLE_Y} powered={system.power !== "off"}
          onGrab={(active) => {
            cartridgeGrab.current = active;
            onGrab(active);
          }} />
      )}
      <OrbitControls
        ref={controls}
        makeDefault
        // On the canvas itself (drei's default is its parent), so the right/middle-button filter
        // above can keep those drags from R3F's handlers without hiding them from the camera.
        domElement={gl.domElement}
        enabled={!cartridgeGrab.current}
        // Right-drag (a two-finger click-and-drag on a Mac trackpad) pans: camera and focus move
        // together. Shift+right-drag orbits instead (OrbitControls swaps pan for rotate under a
        // modifier) and middle-drag orbits, everywhere. Left-drag orbits only in Inspect, so in Play
        // it stays free for the buttons, lid and stylus. The wheel and pinch zoom.
        mouseButtons={{ LEFT: mode === "inspect" ? THREE.MOUSE.ROTATE : (null as never), MIDDLE: THREE.MOUSE.ROTATE, RIGHT: THREE.MOUSE.PAN }}
        touches={{ ONE: mode === "inspect" ? THREE.TOUCH.ROTATE : (null as never), TWO: mode === "inspect" ? THREE.TOUCH.DOLLY_PAN : (null as never) }}
        screenSpacePanning
        enableDamping
        dampingFactor={0.12}
        minDistance={12}
        maxPolarAngle={Math.PI * 0.49}
        target={initialPose.target}
      />
    </>
  );
}

/**
 * Two fingers always move the camera on a touch screen, in Play and Inspect: drag to orbit,
 * pinch to zoom. On a tablet the console fills the view, so the first finger almost always
 * lands on the lid, a button or the touch screen; the second finger cancels whatever the first
 * one started and takes over. Registered in the capture phase before the touch bridge, so the
 * gesture's events never reach the screen or the console's controls.
 */
function twoFingerCamera(
  canvas: HTMLCanvasElement,
  camera: THREE.Camera,
  controls: () => any,
  onMove: () => void,
  canRestore: () => boolean,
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
    if (e.pointerType !== "touch" || !e.isTrusted) return;
    if (gesture || spent.size) {
      e.stopImmediatePropagation();
      spent.add(e.pointerId);
      return;
    }
    if (down.size !== 1) {
      down.set(e.pointerId, { x: e.clientX, y: e.clientY });
      return;
    }
    // Second finger: cancel the first finger's grab, screen stroke or button press.
    e.stopImmediatePropagation();
    e.preventDefault();
    const [first] = down.keys();
    down.set(e.pointerId, { x: e.clientX, y: e.clientY });
    for (const id of down.keys()) spent.add(id);
    canvas.dispatchEvent(new PointerEvent("pointercancel", { pointerId: first, pointerType: "touch", bubbles: true }));
    const ctl = controls();
    if (ctl) ctl.enabled = false;
    gesture = measure();
    onMove();
  };

  const onPointerMove = (e: PointerEvent) => {
    if (!e.isTrusted) return;
    if (down.has(e.pointerId)) down.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!spent.has(e.pointerId)) return;
    e.stopImmediatePropagation();
    if (!gesture || down.size < 2) return;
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
      const ctl = controls();
      if (ctl) ctl.enabled = canRestore();
    }
  };

  const opts = { capture: true };
  canvas.addEventListener("pointerdown", onDown, opts);
  canvas.addEventListener("pointermove", onPointerMove, opts);
  canvas.addEventListener("pointerup", onUp, opts);
  canvas.addEventListener("pointercancel", onUp, opts);
  return () => {
    canvas.removeEventListener("pointerdown", onDown, opts);
    canvas.removeEventListener("pointermove", onPointerMove, opts);
    canvas.removeEventListener("pointerup", onUp, opts);
    canvas.removeEventListener("pointercancel", onUp, opts);
  };
}
