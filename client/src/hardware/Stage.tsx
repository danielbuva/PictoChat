import { Environment, Lightformer, OrbitControls, PerformanceMonitor } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import * as THREE from "three";
import { system } from "../os/System";
import { getVolume, setVolume } from "../os/sound";
import { attachTouchBridge } from "../input/touchBridge";
import { pollGamepads } from "../input/keyboard";
import { getNet } from "../apps/pictochat/session";
import { useStore, type ConsoleModel } from "../store/profile";
import { DSLite, LITE_STRAP_ATTACHMENT } from "./models/DSLite";
import { DSi, DSiXL, OriginalDS, DS_STRAP_ATTACHMENT, DSI_STRAP_ATTACHMENT, DSI_XL_STRAP_ATTACHMENT } from "./models/Handheld";
import { DS_DIMENSIONS, DSI_DIMENSIONS, DSI_XL_DIMENSIONS, modelPoints, tableOffset, type ClamshellDimensions } from "./models/dimensions";
import { BASE_BOTTOM, DEPTH, MAX_OPEN, R, W } from "./dims";
import { canvasTexture } from "./geometry";
import { DEFAULT_SHELL, MODEL_SHELLS } from "./palettes";
import type { ConsoleModelDefinition, ConsoleModelProps } from "./types";
import { ConsoleAccessories } from "./accessories/ConsoleAccessories";
import { useConsoleSway } from "./accessories/useConsoleSway";

export type CameraMode = "play" | "inspect";

export const FOV = 30;
/** Camera elevation in play mode: both screens read well (top ≈ face-on, bottom gently foreshortened). */
const PLAY_ELEVATION = THREE.MathUtils.degToRad(60);
const BG = "#d9d6cf";
const TABLE_Y = BASE_BOTTOM;
const MODELS: Record<ConsoleModel, ConsoleModelDefinition> = {
  lite: { View: DSLite, strapAttachment: LITE_STRAP_ATTACHMENT },
  phat: { View: OriginalDS, dims: DS_DIMENSIONS, strapAttachment: DS_STRAP_ATTACHMENT },
  dsi: { View: DSi, dims: DSI_DIMENSIONS, strapAttachment: DSI_STRAP_ATTACHMENT },
  dsixl: { View: DSiXL, dims: DSI_XL_DIMENSIONS, strapAttachment: DSI_XL_STRAP_ATTACHMENT },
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

/**
 * Fit the fully open console into the viewport: solves the camera distance from fov + aspect so every
 * corner lands inside the free area (minus HUD), then recentres. Works for landscape and portrait.
 */
export function computePlayPose(width: number, height: number, insets = { top: 60, bottom: 30, side: 14 }, pts = modelPoints()) {
  const dir = new THREE.Vector3(0, Math.sin(PLAY_ELEVATION), Math.cos(PLAY_ELEVATION));
  const fwd = dir.clone().negate();
  const right = new THREE.Vector3(1, 0, 0);
  const up = new THREE.Vector3().crossVectors(right, fwd).normalize();
  const tanV = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
  const tanH = tanV * (width / height);
  // Allowed NDC window.
  const xMin = -1 + (2 * insets.side) / width;
  const xMax = 1 - (2 * insets.side) / width;
  const yMin = -1 + (2 * insets.bottom) / height;
  const yMax = 1 - (2 * insets.top) / height;

  const box = new THREE.Box3().setFromPoints(pts);
  const target = box.getCenter(new THREE.Vector3());
  const rel = new THREE.Vector3();
  const extents = (d: number) => {
    const cam = target.clone().addScaledVector(dir, d);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of pts) {
      rel.subVectors(p, cam);
      const z = rel.dot(fwd);
      const x = rel.dot(right) / (z * tanH);
      const y = rel.dot(up) / (z * tanV);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x);
      y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    return { x0, x1, y0, y1 };
  };
  const recentre = (d: number) => {
    const e = extents(d);
    target.addScaledVector(right, ((e.x0 + e.x1) / 2 - (xMin + xMax) / 2) * d * tanH);
    target.addScaledVector(up, ((e.y0 + e.y1) / 2 - (yMin + yMax) / 2) * d * tanV);
  };
  let lo = 5;
  let hi = 400;
  for (let i = 0; i < 40; i++) {
    const d = (lo + hi) / 2;
    recentre(d);
    const e = extents(d);
    const fits = e.x1 - e.x0 <= xMax - xMin && e.y1 - e.y0 <= yMax - yMin;
    if (fits) hi = d;
    else lo = d;
  }
  recentre(hi);
  recentre(hi);
  return { position: target.clone().addScaledVector(dir, hi), target, distance: hi };
}

/** Soft radial "table" that fades into the page background. */
function Table() {
  const tex = useMemo(
    () =>
      canvasTexture(512, 512, (g) => {
        const gr = g.createRadialGradient(256, 256, 0, 256, 256, 256);
        gr.addColorStop(0, "#ebe8e2");
        gr.addColorStop(0.55, "#e2dfd8");
        gr.addColorStop(1, BG);
        g.fillStyle = gr;
        g.fillRect(0, 0, 512, 512);
        // A whisper of grain so the surface reads as a material, not a void.
        const img = g.getImageData(0, 0, 512, 512);
        let s = 7;
        for (let i = 0; i < img.data.length; i += 4) {
          s = (s * 16807) % 2147483647;
          const n = ((s / 2147483647) - 0.5) * 5;
          img.data[i] += n;
          img.data[i + 1] += n;
          img.data[i + 2] += n;
        }
        g.putImageData(img, 0, 0);
      }),
    [],
  );
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, TABLE_Y - 0.002, 2]} raycast={() => null}>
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
function GroundShadows({ dims }: { dims?: ClamshellDimensions }) {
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
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, TABLE_Y + 0.003, depth / 2 - radius]} raycast={() => null} renderOrder={1}>
        <planeGeometry args={[width + pad * 2, depth + pad * 2]} />
        <meshBasicMaterial map={tex} transparent depthWrite={false} toneMapped={false} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, TABLE_Y + 0.006, 0]} receiveShadow raycast={() => null} renderOrder={1}>
        <planeGeometry args={[40, 40]} />
        <shadowMaterial transparent opacity={0.14} color="#2a2014" depthWrite={false} />
      </mesh>
    </>
  );
}

/** The 3D scene: console, lighting, camera rig and the screen-input bridge. */
export function Stage({ mode, lidOpen, onLidToggle }: { mode: CameraMode; lidOpen: boolean; onLidToggle(): void }) {
  useSystemSnapshot();
  const hw = useStore((s) => s.hardware);
  const { View, dims, strapAttachment } = MODELS[hw.model];
  const palettes = MODEL_SHELLS[hw.model];
  const shell = palettes[hw.shell] ?? palettes[DEFAULT_SHELL[hw.model]];
  const hasReset = hw.model === "dsi" || hw.model === "dsixl";
  const net = hasReset && system.activeAppId === "pictochat" ? getNet() : null;
  const wireless = useSyncExternalStore(
    (cb) => net?.on((event) => { if (event.t === "status") cb(); }) ?? (() => {}),
    () => net?.status === "online",
  );
  const modelGroup = useRef<THREE.Group>(null);
  const moveConsole = useConsoleSway();
  const maxOpening = dims?.maxAngle ?? THREE.MathUtils.radToDeg(MAX_OPEN);
  const lastModel = useRef({ model: hw.model, maxOpening });
  const swapTime = useRef(1);
  const atTable = dims ? tableOffset(dims) : 0;
  const [flatLid, setFlatLid] = useState(false);
  const normalOpening = dims ? dims.playAngle / dims.maxAngle : 1;
  const bottomRef = useRef<THREE.Mesh>(null);
  const controls = useRef<any>(null);
  const { gl, camera, scene, size } = useThree();
  const setDpr = useThree((s) => s.setDpr);
  if (import.meta.env.DEV) (window as any).__scene = { scene, camera, gl };
  const lid = useRef(lidOpen ? normalOpening : 0);
  const lidVel = useRef(0);
  const drag = useRef<{ active: boolean; value: number }>({ active: false, value: 0 });
  const backlight = useRef(0);
  const [volume, setVol] = useState(getVolume);
  const latest = useRef({ lidOpen, mode, onLidToggle });
  latest.current = { lidOpen, mode, onLidToggle };

  // ---- framing ----------------------------------------------------------
  const [initialPose] = useState(() => computePlayPose(size.width, size.height, hudInsets(), modelPoints(dims)));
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
  useEffect(() => {
    pose.current = computePlayPose(size.width, size.height, hudInsets(), modelPoints(dims, flatLid));
  }, [size.width, size.height, insetsKey, dims, flatLid]);
  useEffect(() => {
    if (!lidOpen) setFlatLid(false);
  }, [lidOpen]);
  useLayoutEffect(() => {
    if (lastModel.current.model === hw.model) return;
    const angleRatio = lastModel.current.maxOpening / maxOpening;
    lid.current = Math.min(lid.current * angleRatio, 1);
    lidVel.current *= angleRatio;
    lastModel.current = { model: hw.model, maxOpening };
    swapTime.current = matchMedia("(prefers-reduced-motion: reduce)").matches ? 1 : 0;
  }, [hw.model, maxOpening]);
  const snapped = useRef(false);
  const sph = useMemo(() => ({ cur: new THREE.Spherical(), goal: new THREE.Spherical(), off: new THREE.Vector3() }), []);

  const maxDpr = Math.min(2, typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1);
  const dpr = useRef(maxDpr);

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

  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    pollGamepads(system);
    system.frame(dt, state.clock.elapsedTime * 1000);

    // The model can change while the same scene, touch bridge and system keep running.
    swapTime.current = Math.min(1, swapTime.current + dt / 0.27);

    // ---- lid: direct drag, else a slightly under-damped spring (tiny physical overshoot) ----
    if (drag.current.active) {
      const v = drag.current.value;
      lidVel.current = THREE.MathUtils.lerp(lidVel.current, (v - lid.current) / Math.max(dt, 1e-3), 0.5);
      lid.current = v;
    } else {
      const k = 70;
      const c = 2 * Math.sqrt(k) * 0.82;
      const target = latest.current.lidOpen ? (flatLid ? 1 : normalOpening) : 0;
      const limit = dims ? 1 : 1.015;
      lidVel.current += (k * (target - lid.current) - c * lidVel.current) * dt;
      lid.current = THREE.MathUtils.clamp(lid.current + lidVel.current * dt, 0, limit);
      if ((lid.current === 0 && lidVel.current < 0) || (lid.current >= limit && lidVel.current > 0)) lidVel.current = 0;
    }
    system.setLid(lid.current > 0.35);
    if (modelGroup.current) {
      moveConsole(modelGroup.current, controls.current, mode === "inspect", lid.current,
        atTable + 0.82 * (1 - swapTime.current) ** 3, dims?.width ?? W, dims?.depth ?? DEPTH, dt);
    }

    // ---- backlight: quick fade up on wake, slower fade to dark ----
    const light = system.backlight; // 0 when off/asleep, else the brightness level
    backlight.current += (light - backlight.current) * Math.min(1, dt * (light > backlight.current ? 9 : 5));

    // ---- camera: in play mode, glide to the framed pose (spherical, so it never cuts through the console) ----
    const ctl = controls.current;
    if (latest.current.mode === "play") {
      const goal = pose.current;
      const tgt: THREE.Vector3 = ctl?.target ?? new THREE.Vector3();
      if (!snapped.current) {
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
    if (controls.current) controls.current.enabled = active ? false : latest.current.mode === "inspect";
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
      <color attach="background" args={[BG]} />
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
      <hemisphereLight args={["#fffaf2", "#bdb6aa", 0.55]} />
      <directionalLight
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
      <Table />
      <group ref={modelGroup} position={[0, atTable, 0]}>
        <View key={hw.model}
          topTexture={system.screens.top.texture}
          bottomTexture={system.screens.bottom.texture}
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
      <GroundShadows dims={dims} />
      <OrbitControls
        ref={controls}
        makeDefault
        enabled={mode === "inspect"}
        enablePan={false}
        enableDamping
        dampingFactor={0.12}
        minDistance={12}
        maxDistance={Math.max(60, pose.current.distance * 1.4)}
        maxPolarAngle={Math.PI * 0.49}
        target={pose.current.target}
      />
    </>
  );
}
