import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { Button } from "../os/types";
import type { ConsoleModelProps } from "./types";
import {
  BASE_BOTTOM,
  BASE_TOP,
  DEPTH,
  FRONT,
  LID_D,
  MAX_OPEN,
  R,
  SCREEN_H,
  SCREEN_W,
  SCREEN_Z,
  TB,
  TL,
  W,
} from "./dims";
import {
  barrelGeometry,
  buttonGeometry,
  canvasTexture,
  crossGeometry,
  glowTexture,
  letterTexture,
  luminance,
  roundedRectShape,
  slabGeometry,
  surfaceNoise,
} from "./geometry";

/**
 * Procedurally modelled DS Lite–style handheld (original geometry, no extracted assets).
 * Every part is built from simple profiles (extruded rounded rectangles, lathes) in dims.ts units.
 */

const NO_RAYCAST = () => null;
const X_AXIS = new THREE.Vector3(1, 0, 0);

// Shared helpers ------------------------------------------------------------

/** Follow one pointer on the window until it is released (works outside the canvas / off the mesh). */
function followPointer(pointerId: number, move: (e: PointerEvent) => void, end: (e: PointerEvent) => void) {
  const mv = (e: PointerEvent) => e.pointerId === pointerId && move(e);
  const up = (e: PointerEvent) => {
    if (e.pointerId !== pointerId) return;
    window.removeEventListener("pointermove", mv);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", up);
    end(e);
  };
  window.addEventListener("pointermove", mv);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
}

/** Exponential approach, frame-rate independent. */
const approach = (cur: number, target: number, rate: number, dt: number) => cur + (target - cur) * (1 - Math.exp(-rate * dt));

function usePointerTools() {
  const get = useThree((s) => s.get);
  const tmp = useMemo(() => new THREE.Vector3(), []);
  return useMemo(
    () => ({
      /** Pointer → NDC. */
      ndc(e: { clientX: number; clientY: number }) {
        const r = get().gl.domElement.getBoundingClientRect();
        return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      },
      project(world: THREE.Vector3) {
        tmp.copy(world).project(get().camera);
        return new THREE.Vector2(tmp.x, tmp.y);
      },
      raycaster(ndc: THREE.Vector2) {
        const rc = new THREE.Raycaster();
        rc.setFromCamera(ndc, get().camera);
        return rc;
      },
      aspect() {
        const s = get().size;
        return s.width / Math.max(1, s.height);
      },
    }),
    [get, tmp],
  );
}

/**
 * Find the parameter value v ∈ [lo, hi] whose 3D point (pointAt(v)) projects closest to the pointer.
 * Robust from any camera angle, unlike mapping raw pixel deltas.
 */
function solveParam(
  tools: ReturnType<typeof usePointerTools>,
  pointer: THREE.Vector2,
  pointAt: (v: number) => THREE.Vector3,
  lo: number,
  hi: number,
) {
  const a = tools.aspect();
  let best = lo;
  let bestD = Infinity;
  const steps = 64;
  for (let i = 0; i <= steps; i++) {
    const v = lo + ((hi - lo) * i) / steps;
    const p = tools.project(pointAt(v));
    const d = ((p.x - pointer.x) * a) ** 2 + (p.y - pointer.y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = v;
    }
  }
  return best;
}

// Screens -------------------------------------------------------------------

function ScreenMesh({ texture, backlight, meshRef }: { texture: THREE.Texture; backlight: React.RefObject<number>; meshRef?: React.Ref<THREE.Mesh> }) {
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }), [texture]);
  useEffect(() => () => mat.dispose(), [mat]);
  useFrame(() => {
    // Unlit LCD: a dark grey-green panel, brought up by the backlight.
    const b = backlight.current;
    mat.color.setRGB(0.035 + 0.965 * b, 0.04 + 0.96 * b, 0.038 + 0.962 * b);
  });
  return (
    <mesh ref={meshRef} material={mat} rotation={[-Math.PI / 2, 0, 0]}>
      <planeGeometry args={[SCREEN_W, SCREEN_H]} />
    </mesh>
  );
}

/** Screen window: a matte black frame, the pixel-crisp LCD, and an additive glass layer that only adds reflections. */
function ScreenAssembly({
  texture,
  backlight,
  meshRef,
  frame,
  glass,
}: {
  texture: THREE.Texture;
  backlight: React.RefObject<number>;
  meshRef?: React.Ref<THREE.Mesh>;
  frame: THREE.Material;
  glass: THREE.Material;
}) {
  const frameGeo = useMemo(() => new THREE.ShapeGeometry(roundedRectShape(SCREEN_W + 0.5, SCREEN_H + 0.5, 0.12), 6), []);
  return (
    <group>
      <mesh geometry={frameGeo} material={frame} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.002, 0]} raycast={NO_RAYCAST} receiveShadow />
      <group position={[0, 0.006, 0]}>
        <ScreenMesh texture={texture} backlight={backlight} meshRef={meshRef} />
      </group>
      <mesh material={glass} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, 0]} raycast={NO_RAYCAST} renderOrder={2}>
        <planeGeometry args={[SCREEN_W + 0.5, SCREEN_H + 0.5]} />
      </mesh>
    </group>
  );
}

// Buttons -------------------------------------------------------------------

type Press = (b: Button, e: ThreeEvent<PointerEvent>) => void;

function FaceButton({
  id,
  position,
  geometry,
  material,
  held,
  press,
  travel = 0.075,
}: {
  id: Button;
  position: [number, number, number];
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  held: boolean;
  press: Press;
  travel?: number;
}) {
  const ref = useRef<THREE.Mesh>(null);
  const off = useRef(0);
  useFrame((_, dt) => {
    // Fast, eased travel down; slightly softer spring back.
    off.current = approach(off.current, held ? 1 : 0, held ? 45 : 28, Math.min(dt, 0.05));
    if (ref.current) ref.current.position.y = position[1] - off.current * travel;
  });
  return (
    <mesh
      ref={ref}
      geometry={geometry}
      material={material}
      position={position}
      castShadow
      userData={{ button: id }}
      onPointerDown={(e) => press(id, e)}
    />
  );
}

function DPad({
  material,
  held,
  onButton,
  onGrab,
  position,
}: {
  material: THREE.Material;
  held: ReadonlySet<Button>;
  onButton(b: Button, d: boolean): void;
  onGrab?(a: boolean): void;
  position: [number, number, number];
}) {
  const geo = useMemo(() => crossGeometry(1.86, 0.6, 0.2), []);
  const group = useRef<THREE.Group>(null);
  const tilt = useRef({ x: 0, z: 0, y: 0 });
  const tools = usePointerTools();
  const plane = useMemo(() => new THREE.Plane(), []);

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const t = 0.085; // rocker tilt (rad) toward the pressed arm
    const tx = (held.has("DOWN") ? t : 0) - (held.has("UP") ? t : 0);
    const tz = (held.has("LEFT") ? t : 0) - (held.has("RIGHT") ? t : 0);
    const any = held.has("UP") || held.has("DOWN") || held.has("LEFT") || held.has("RIGHT");
    tilt.current.x = approach(tilt.current.x, tx, 40, dt);
    tilt.current.z = approach(tilt.current.z, tz, 40, dt);
    tilt.current.y = approach(tilt.current.y, any ? -0.025 : 0, 40, dt);
    if (group.current) {
      group.current.rotation.set(tilt.current.x, 0, tilt.current.z);
      group.current.position.y = position[1] + tilt.current.y;
    }
  });

  const dirAt = (local: THREE.Vector3): Button | null => {
    if (Math.max(Math.abs(local.x), Math.abs(local.z)) < 0.14) return null;
    return Math.abs(local.x) > Math.abs(local.z) ? (local.x > 0 ? "RIGHT" : "LEFT") : local.z > 0 ? "DOWN" : "UP";
  };

  const onDown = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    if (!group.current) return;
    const parent = group.current.parent!;
    const toLocal = (world: THREE.Vector3) => parent.worldToLocal(world.clone()).sub(new THREE.Vector3(...position));
    let cur = dirAt(toLocal(e.point));
    if (cur) onButton(cur, true);
    onGrab?.(true);
    // Rolling the thumb across the pad switches direction (projected onto the pad's plane).
    const up = new THREE.Vector3(0, 1, 0).transformDirection(parent.matrixWorld);
    plane.setFromNormalAndCoplanarPoint(up, e.point);
    followPointer(
      e.pointerId,
      (ev) => {
        const hit = new THREE.Vector3();
        if (!tools.raycaster(tools.ndc(ev)).ray.intersectPlane(plane, hit)) return;
        const local = toLocal(hit);
        if (Math.hypot(local.x, local.z) > 1.6) return;
        const next = dirAt(local);
        if (next !== cur) {
          if (cur) onButton(cur, false);
          if (next) onButton(next, true);
          cur = next;
        }
      },
      () => {
        if (cur) onButton(cur, false);
        onGrab?.(false);
      },
    );
  };

  return (
    <group ref={group} position={position}>
      <mesh geometry={geo} material={material} castShadow onPointerDown={onDown} />
    </group>
  );
}

// The console ---------------------------------------------------------------

export function DSLite(p: ConsoleModelProps) {
  const held = p.held;
  const tools = usePointerTools();
  const gl = useThree((s) => s.gl);
  const lidGroup = useRef<THREE.Group>(null);
  const root = useRef<THREE.Group>(null);
  // Latest props for long-lived pointer handlers.
  const latest = useRef(p);
  latest.current = p;

  // ---- materials ----------------------------------------------------------
  const noise = surfaceNoise();
  const shellMat = useMemo(() => {
    const m = new THREE.MeshPhysicalMaterial({
      color: p.colors.shell,
      roughness: 0.34,
      roughnessMap: noise,
      metalness: p.colors.metalness ?? 0,
      clearcoat: 1,
      clearcoatRoughness: 0.045,
      clearcoatRoughnessMap: noise,
      envMapIntensity: 0.9,
    });
    return m;
  }, [p.colors.shell, p.colors.metalness, noise]);
  const dark = luminance(p.colors.shell) < 0.12;
  const trimMat = useMemo(() => {
    // Hinge barrel / shoulders: same plastic, a touch deeper (moulded separately).
    const c = new THREE.Color(p.colors.shell).multiplyScalar(dark ? 1.35 : 0.9);
    return new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.3, metalness: p.colors.metalness ?? 0, clearcoat: 0.7, clearcoatRoughness: 0.12, roughnessMap: noise });
  }, [p.colors.shell, p.colors.metalness, dark, noise]);
  const buttonMat = useMemo(
    () => new THREE.MeshPhysicalMaterial({ color: p.colors.buttons, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.3 }),
    [p.colors.buttons],
  );
  const letterMats = useMemo(() => {
    const out = {} as Record<"A" | "B" | "X" | "Y", THREE.MeshPhysicalMaterial>;
    for (const l of ["A", "B", "X", "Y"] as const)
      out[l] = new THREE.MeshPhysicalMaterial({ map: letterTexture(l, p.colors.buttons), roughness: 0.36, clearcoat: 0.5, clearcoatRoughness: 0.2 });
    return out;
  }, [p.colors.buttons]);
  const smallBtnMat = useMemo(() => new THREE.MeshPhysicalMaterial({ color: dark ? "#3a3a3d" : "#c9c9c6", roughness: 0.3, metalness: 0.15, clearcoat: 0.6 }), [dark]);
  const frameMat = useMemo(() => new THREE.MeshBasicMaterial({ color: "#0a0a0b" }), []);
  const holeMat = useMemo(() => new THREE.MeshBasicMaterial({ color: "#060606" }), []);
  const glassMat = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: "#000000",
        roughness: 0.06,
        metalness: 0,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        envMapIntensity: 0.4,
      }),
    [],
  );
  const metalMat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#b9bcc0", roughness: 0.28, metalness: 0.85 }), []);
  useEffect(
    () => () => {
      shellMat.dispose();
      trimMat.dispose();
      buttonMat.dispose();
      smallBtnMat.dispose();
      Object.values(letterMats).forEach((m) => {
        m.map?.dispose();
        m.dispose();
      });
    },
    [shellMat, trimMat, buttonMat, smallBtnMat, letterMats],
  );

  // Pixel-crisp screens: nearest magnification (set by Screen), plus anisotropy for oblique views.
  useLayoutEffect(() => {
    const a = Math.min(8, gl.capabilities.getMaxAnisotropy());
    for (const t of [p.topTexture, p.bottomTexture]) {
      if (t.anisotropy !== a) {
        t.anisotropy = a;
        t.needsUpdate = true;
      }
    }
  }, [gl, p.topTexture, p.bottomTexture]);

  // ---- geometry -----------------------------------------------------------
  const geo = useMemo(() => {
    const base = slabGeometry(W, DEPTH, TB, 0.55, 1.0, 0.3);
    const lid = slabGeometry(W, LID_D, TL, 0.5, 1.0, 0.27);
    const knuckleLen = 1.22;
    const gap = 0.07;
    const barrelLen = W - 2 * (0.08 + knuckleLen + gap);
    return {
      base,
      lid,
      barrel: barrelGeometry(R - 0.012, barrelLen, 0.05, 0.05),
      barrelLen,
      knuckleL: barrelGeometry(R - 0.002, knuckleLen, 0.32, 0.05),
      knuckleR: barrelGeometry(R - 0.002, knuckleLen, 0.05, 0.32),
      knuckleX: W / 2 - 0.08 - knuckleLen / 2,
      core: new THREE.CylinderGeometry(R - 0.12, R - 0.12, W - 0.6, 20).rotateZ(Math.PI / 2),
      face: buttonGeometry(0.31, 0.3, 0.02, 0.07),
      small: buttonGeometry(0.17, 0.26, 0.015, 0.05),
      ring: new THREE.RingGeometry(0.3, 0.355, 36).rotateX(-Math.PI / 2),
      ringSmall: new THREE.RingGeometry(0.165, 0.205, 28).rotateX(-Math.PI / 2),
      dpadWell: new THREE.ShapeGeometry(crossOutline(1.95, 0.68), 4).rotateX(-Math.PI / 2),
      shoulder: slabGeometry(2.25, 0.6, 0.5, 0.22, 0.22, 0.16),
      speaker: new THREE.CircleGeometry(0.045, 10).rotateX(-Math.PI / 2),
      stylus: barrelGeometry(0.2, 8.75, 0.12, 0.2),
    };
  }, []);

  // ---- layout (base top-face frame: y=0 is the base's top surface, z from the hinge) ----
  const BTN_Y = -0.18; // face buttons sit in holes; their tops protrude ~0.12
  const abxy: [Button, number, number][] = [
    ["X", 4.95, 2.12],
    ["Y", 4.32, 2.75],
    ["A", 5.58, 2.75],
    ["B", 4.95, 3.38],
  ];
  const smalls: [Button, number, number][] = [
    ["START", 5.35, 4.62],
    ["SELECT", 5.35, 5.22],
  ];

  // Instanced holes/rings around round buttons (one draw call each kind).
  const ringRef = useRef<THREE.InstancedMesh>(null);
  const ringSmallRef = useRef<THREE.InstancedMesh>(null);
  const speakerRef = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    abxy.forEach(([, x, z], i) => ringRef.current?.setMatrixAt(i, m.makeTranslation(x, 0.003, z)));
    smalls.forEach(([, x, z], i) => ringSmallRef.current?.setMatrixAt(i, m.makeTranslation(x, 0.003, z)));
    // Speaker grilles: a small hex cluster each side of the top screen.
    let i = 0;
    for (const side of [-1, 1])
      for (const [hx, hz] of hexCluster(0.2)) speakerRef.current?.setMatrixAt(i++, m.makeTranslation(side * 4.9 + hx, 0.002, hz));
    for (const r of [ringRef, ringSmallRef, speakerRef]) if (r.current) r.current.instanceMatrix.needsUpdate = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Printed labels next to START / SELECT.
  const printTex = useMemo(
    () =>
      canvasTexture(256, 208, (g) => {
        g.clearRect(0, 0, 256, 208);
        g.font = "600 30px ui-rounded, 'SF Pro Rounded', 'Arial Rounded MT Bold', system-ui, sans-serif";
        g.textAlign = "right";
        g.textBaseline = "middle";
        g.fillStyle = luminance(p.colors.shell) > 0.4 ? "rgba(40,40,40,0.62)" : "rgba(235,235,235,0.6)";
        g.fillText("START", 240, 42);
        g.fillText("SELECT", 240, 166);
      }),
    [p.colors.shell],
  );
  useEffect(() => () => printTex.dispose(), [printTex]);

  // ---- press handling -----------------------------------------------------
  const press: Press = (b, e) => {
    e.stopPropagation();
    latest.current.onButton(b, true);
    latest.current.onGrab?.(true);
    followPointer(
      e.pointerId,
      () => {},
      () => {
        latest.current.onButton(b, false);
        latest.current.onGrab?.(false);
      },
    );
  };

  // ---- lid: drag to open/close -------------------------------------------
  const onLidDown = (e: ThreeEvent<PointerEvent>) => {
    if (e.button > 0 || !lidGroup.current || !root.current) return;
    e.stopPropagation();
    const local = lidGroup.current.worldToLocal(e.point.clone());
    const start = { x: e.clientX, y: e.clientY };
    const startLid = latest.current.lid.current;
    let dragging = false;
    let value = startLid;
    latest.current.onGrab?.(true);
    const rootM = root.current.matrixWorld.clone();
    const pointAt = (v: number) => local.clone().applyAxisAngle(X_AXIS, -v * MAX_OPEN).applyMatrix4(rootM);
    followPointer(
      e.pointerId,
      (ev) => {
        if (!dragging) {
          if (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 5) return;
          dragging = true;
          latest.current.onLidDrag?.("start", value);
        }
        const ptr = tools.ndc(ev);
        // Search near the current opening so the solution stays continuous.
        value = solveParam(tools, ptr, pointAt, Math.max(0, value - 0.3), Math.min(1, value + 0.3));
        latest.current.onLidDrag?.("move", value);
      },
      () => {
        latest.current.onGrab?.(false);
        if (dragging) latest.current.onLidDrag?.("end", value);
        else if (startLid < 0.1) latest.current.onLidToggle(); // a tap on the closed lid opens it
      },
    );
  };

  useFrame(() => {
    if (lidGroup.current) lidGroup.current.rotation.x = -p.lid.current * MAX_OPEN;
  });

  // ---- power switch, LEDs, volume, stylus ---------------------------------
  const powerKnob = useRef<THREE.Mesh>(null);
  const powerKick = useRef(-10);
  const clock = useThree((s) => s.clock);
  const lastPowered = useRef(p.powered);
  if (lastPowered.current !== p.powered) {
    lastPowered.current = p.powered;
    powerKick.current = clock.elapsedTime;
  }
  const POWER_Z = FRONT - 2.05;

  const ledMat = useMemo(() => new THREE.MeshBasicMaterial({ color: "#1d2a1f", toneMapped: false }), []);
  const chargeMat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#5a2d10", roughness: 0.25, emissive: "#1a0800" }), []);
  const glowMat = useMemo(
    () => new THREE.SpriteMaterial({ map: glowTexture(), color: "#45ff6a", transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 }),
    [],
  );
  const ledAngle = THREE.MathUtils.degToRad(28);
  const ledPos = (x: number, out = 0): [number, number, number] => [x, Math.sin(ledAngle) * (R + out), Math.cos(ledAngle) * (R + out)];

  const VOL_Z = FRONT - 2.1;
  const VOL_TRAVEL = 0.62;
  const volKnob = useRef<THREE.Mesh>(null);
  const volShown = useRef(p.volume ?? 0.5);

  const stylus = useRef<THREE.Group>(null);
  const stylusOut = useRef(false);
  const stylusPos = useRef(0);

  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const t = state.clock.elapsedTime;
    // Power switch: spring-loaded slide toward the front, then back.
    const k = t - powerKick.current;
    const slide = k < 0 ? 0 : k < 0.09 ? 1 - (1 - k / 0.09) ** 2 : Math.max(0, 1 - ((k - 0.16) / 0.22) ** 2 * (k > 0.16 ? 1 : 0));
    if (powerKnob.current) powerKnob.current.position.z = POWER_Z + slide * 0.2;

    // LEDs: steady green when on; slow amber-green breathing while asleep.
    const lp = latest.current;
    let glow = 0;
    if (lp.powered && lp.asleep) {
      const s = 0.5 - 0.5 * Math.cos((t * Math.PI * 2) / 2.6);
      ledMat.color.setRGB(0.12 + 0.75 * s, 0.1 + 0.62 * s, 0.02 + 0.05 * s);
      glowMat.color.setRGB(1, 0.75, 0.2);
      glow = 0.15 + 0.5 * s;
    } else if (lp.powered) {
      ledMat.color.setRGB(0.35, 1.0, 0.42);
      glowMat.color.setRGB(0.35, 1, 0.45);
      glow = 0.5;
    } else {
      ledMat.color.setRGB(0.09, 0.13, 0.1);
      glow = 0;
    }
    glowMat.opacity = approach(glowMat.opacity, glow, 12, dt);

    // Volume knob follows the value (ease so external changes glide).
    volShown.current = approach(volShown.current, lp.volume ?? 0.5, 25, dt);
    if (volKnob.current) volKnob.current.position.z = VOL_Z + (0.5 - volShown.current) * VOL_TRAVEL;

    // Stylus slides out of / back into its silo.
    stylusPos.current = approach(stylusPos.current, stylusOut.current ? 1 : 0, 9, dt);
    if (stylus.current) stylus.current.position.x = stylusPos.current * 5.2;
  });

  const onVolDown = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    if (!root.current) return;
    latest.current.onGrab?.(true);
    const rootM = root.current.matrixWorld.clone();
    const pointAt = (v: number) => new THREE.Vector3(-W / 2 - 0.06, BASE_TOP - TB / 2, VOL_Z + (0.5 - v) * VOL_TRAVEL).applyMatrix4(rootM);
    const update = (ev: PointerEvent) => latest.current.onVolume?.(solveParam(tools, tools.ndc(ev), pointAt, 0, 1));
    followPointer(e.pointerId, update, () => latest.current.onGrab?.(false));
  };

  // ---- scene graph ----------------------------------------------------------
  const sideY = BASE_TOP - TB / 2;
  return (
    <group ref={root}>
      {/* ================= base ================= */}
      <mesh geometry={geo.base} material={shellMat} position={[0, BASE_TOP - TB / 2, DEPTH / 2 - R]} castShadow receiveShadow />

      {/* top face of the base */}
      <group position={[0, BASE_TOP, 0]}>
        <group position={[0, 0, SCREEN_Z]}>
          <ScreenAssembly texture={p.bottomTexture} backlight={p.backlight} meshRef={p.bottomScreenRef} frame={frameMat} glass={glassMat} />
        </group>

        {/* D-pad sits in a shallow dark well */}
        <mesh geometry={geo.dpadWell} material={holeMat} position={[-4.95, 0.002, 2.75]} raycast={NO_RAYCAST} />
        <DPad material={buttonMat} held={held} onButton={p.onButton} onGrab={p.onGrab} position={[-4.95, -0.06, 2.75]} />

        <instancedMesh ref={ringRef} args={[geo.ring, holeMat, 4]} raycast={NO_RAYCAST} />
        {abxy.map(([b, x, z]) => (
          <FaceButton key={b} id={b} position={[x, BTN_Y, z]} geometry={geo.face} material={letterMats[b as "A"]} held={held.has(b)} press={press} />
        ))}
        <instancedMesh ref={ringSmallRef} args={[geo.ringSmall, holeMat, 2]} raycast={NO_RAYCAST} />
        {smalls.map(([b, x, z]) => (
          <FaceButton key={b} id={b} position={[x, -0.18, z]} geometry={geo.small} material={smallBtnMat} held={held.has(b)} press={press} travel={0.06} />
        ))}
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[4.45, 0.004, 4.92]} raycast={NO_RAYCAST}>
          <planeGeometry args={[1.23, 1.0]} />
          <meshBasicMaterial map={printTex} transparent depthWrite={false} toneMapped={false} />
        </mesh>
      </group>

      {/* front face: game-cartridge slot (dust-covered) */}
      <mesh position={[0, BASE_TOP - TB * 0.62, FRONT + 0.001]} raycast={NO_RAYCAST}>
        <planeGeometry args={[6.4, 0.13]} />
        <meshStandardMaterial color="#1a1a1c" roughness={0.6} />
      </mesh>

      {/* right side: power slide switch */}
      <group position={[W / 2, sideY, 0]}>
        <mesh position={[0.004, 0, POWER_Z + 0.1]} rotation={[0, Math.PI / 2, 0]} raycast={NO_RAYCAST}>
          <planeGeometry args={[0.56, 0.24]} />
          <meshBasicMaterial color="#101012" />
        </mesh>
        <mesh
          ref={powerKnob}
          position={[0.035, 0, POWER_Z]}
          material={smallBtnMat}
          castShadow
          onPointerDown={(e) => {
            e.stopPropagation();
            powerKick.current = clock.elapsedTime;
            p.onPower();
          }}
        >
          <boxGeometry args={[0.1, 0.17, 0.3]} />
        </mesh>
        {/* stylus silo + stylus, entering from the right side near the back */}
        <mesh position={[0.004, 0.02, 0.6]} rotation={[0, Math.PI / 2, 0]} raycast={NO_RAYCAST}>
          <circleGeometry args={[0.24, 24]} />
          <meshBasicMaterial color="#070707" />
        </mesh>
        <group ref={stylus} position={[0, 0.02, 0.6]}>
          <mesh
            geometry={geo.stylus}
            material={trimMat}
            position={[-8.75 / 2 + 0.16, 0, 0]}
            castShadow
            onPointerDown={(e) => {
              e.stopPropagation();
              stylusOut.current = !stylusOut.current;
            }}
          />
        </group>
      </group>

      {/* left side: volume slider */}
      <group position={[-W / 2, sideY, 0]}>
        <mesh position={[-0.004, 0, VOL_Z]} rotation={[0, -Math.PI / 2, 0]} raycast={NO_RAYCAST}>
          <planeGeometry args={[VOL_TRAVEL + 0.32, 0.16]} />
          <meshBasicMaterial color="#0c0c0d" />
        </mesh>
      </group>
      <mesh ref={volKnob} position={[-W / 2 - 0.05, sideY, VOL_Z]} material={smallBtnMat} castShadow onPointerDown={onVolDown}>
        <boxGeometry args={[0.12, 0.13, 0.3]} />
      </mesh>

      {/* rear corners: L / R shoulder buttons */}
      {(
        [
          ["L", -1],
          ["R", 1],
        ] as [Button, number][]
      ).map(([b, s]) => (
        <Shoulder key={b} id={b} side={s} geometry={geo.shoulder} material={trimMat} held={held.has(b)} press={press} />
      ))}

      {/* ================= hinge ================= */}
      <mesh geometry={geo.core} material={holeMat} raycast={NO_RAYCAST} />
      <mesh geometry={geo.knuckleL} material={shellMat} position={[-geo.knuckleX, 0, 0]} castShadow receiveShadow />
      <mesh geometry={geo.knuckleR} material={shellMat} position={[geo.knuckleX, 0, 0]} castShadow receiveShadow />
      {/* power (green) + charge (amber) LEDs on the right hinge knuckle */}
      <mesh position={ledPos(geo.knuckleX - 0.32)} rotation={[-ledAngle, 0, 0]} material={ledMat} scale={[1, 1, 0.45]} raycast={NO_RAYCAST}>
        <sphereGeometry args={[0.065, 14, 8]} />
      </mesh>
      <mesh position={ledPos(geo.knuckleX + 0.02)} rotation={[-ledAngle, 0, 0]} material={chargeMat} scale={[1, 1, 0.45]} raycast={NO_RAYCAST}>
        <sphereGeometry args={[0.065, 14, 8]} />
      </mesh>
      <sprite position={ledPos(geo.knuckleX - 0.32, 0.08)} material={glowMat} scale={[0.42, 0.42, 0.42]} raycast={NO_RAYCAST} />

      {/* ================= lid ================= */}
      <group ref={lidGroup} onPointerDown={onLidDown}>
        <mesh geometry={geo.lid} material={shellMat} position={[0, 0, LID_D / 2]} castShadow receiveShadow />
        {/* the lid's rounded rear edge is the central hinge barrel */}
        <mesh geometry={geo.barrel} material={shellMat} castShadow receiveShadow />
        {/* inner face (faces -Y when closed): flip so +Y points out of the face, +Z toward the hinge */}
        <group position={[0, -R, SCREEN_Z]} rotation={[Math.PI, 0, 0]}>
          <ScreenAssembly texture={p.topTexture} backlight={p.backlight} frame={frameMat} glass={glassMat} />
          <instancedMesh ref={speakerRef} args={[geo.speaker, holeMat, 14]} raycast={NO_RAYCAST} />
        </group>
        {/* hinge pin caps visible in the barrel ends */}
        {[-1, 1].map((s) => (
          <mesh key={s} position={[s * (geo.barrelLen / 2 + 0.002), 0, 0]} rotation={[0, (s * Math.PI) / 2, 0]} material={metalMat} raycast={NO_RAYCAST}>
            <circleGeometry args={[0.16, 18]} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

function Shoulder({
  id,
  side,
  geometry,
  material,
  held,
  press,
}: {
  id: Button;
  side: number;
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  held: boolean;
  press: Press;
}) {
  const ref = useRef<THREE.Mesh>(null);
  const off = useRef(0);
  const x = side * (W / 2 - 1.38);
  const y = BASE_TOP - TB * 0.5;
  const z = -R - 0.02;
  useFrame((_, dt) => {
    off.current = approach(off.current, held ? 1 : 0, held ? 45 : 28, Math.min(dt, 0.05));
    if (ref.current) {
      ref.current.position.y = y - off.current * 0.06;
      ref.current.position.z = z + off.current * 0.05;
    }
  });
  return <mesh ref={ref} geometry={geometry} material={material} position={[x, y, z]} castShadow onPointerDown={(e) => press(id, e)} />;
}

/** Outline of the D-pad well (a slightly larger cross). */
function crossOutline(len: number, arm: number) {
  const L = len / 2;
  const w = arm / 2;
  const s = new THREE.Shape();
  const pts: [number, number][] = [
    [w, w], [w, L], [-w, L], [-w, w], [-L, w], [-L, -w], [-w, -w], [-w, -L], [w, -L], [w, -w], [L, -w], [L, w],
  ];
  s.moveTo(...pts[0]);
  for (const q of pts.slice(1)) s.lineTo(...q);
  s.closePath();
  return s;
}

function hexCluster(pitch: number): [number, number][] {
  const out: [number, number][] = [[0, 0]];
  for (let i = 0; i < 6; i++) out.push([Math.cos((i * Math.PI) / 3) * pitch, Math.sin((i * Math.PI) / 3) * pitch]);
  return out;
}
