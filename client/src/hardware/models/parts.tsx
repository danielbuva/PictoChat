import { ModelActive, useModelFrame } from "./modelActivity";
import { useThree, type ThreeEvent } from "@react-three/fiber";
import { useContext, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { registerStylus } from "../stylus";
import type { ConsoleModelProps } from "../types";
import type { Button } from "../../os/types";
import { SCREEN_W, SCREEN_H } from "../dims";
import { crossGeometry, roundedRectShape } from "../geometry";
import { MOTION_EPSILON, staticTransform } from "../sceneMotion";

export const NO_RAYCAST = () => null;

// Shared helpers ------------------------------------------------------------

/** Keep drags and button holds tracking off-canvas, and release them on model swap. */
export function usePointerTracking() {
  const shown = useContext(ModelActive);
  const active = useRef(new Map<number, () => void>());
  useLayoutEffect(() => () => {
    for (const cancel of active.current.values()) cancel();
  }, [shown]);

  return (pointerId: number, move: (e: PointerEvent) => void, end: (e?: PointerEvent) => void) => {
    active.current.get(pointerId)?.();
    const finish = (event?: PointerEvent) => {
      active.current.delete(pointerId);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);
      window.removeEventListener("blur", cancel);
      end(event);
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerId === pointerId) move(e);
    };
    const onEnd = (e: PointerEvent) => {
      if (e.pointerId === pointerId) finish(e.type === "pointerup" ? e : undefined);
    };
    const cancel = () => finish();
    active.current.set(pointerId, cancel);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onEnd);
    window.addEventListener("blur", cancel);
  };
}

/** Exponential approach, frame-rate independent. */
export const approach = (cur: number, target: number, rate: number, dt: number) => {
  const remaining = target - cur;
  return Math.abs(remaining) < MOTION_EPSILON ? target : cur + remaining * (1 - Math.exp(-rate * dt));
};

export function usePointerTools() {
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
export function solveParam(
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

const X_AXIS = new THREE.Vector3(1, 0, 0);

/** Animate a right-side stylus locally and expose the same target to the Accessories panel. */
export function SlidingStylus({ controls, travel, mouthX, grip, shaft, material, shaftMaterial = material, position, shaftX = 0, name }: {
  controls: ConsoleModelProps;
  travel: number;
  mouthX?: number;
  grip: THREE.BufferGeometry;
  shaft: THREE.BufferGeometry;
  material: THREE.Material;
  shaftMaterial?: THREE.Material;
  position?: [number, number, number];
  shaftX?: number;
  name?: string;
}) {
  const tools = usePointerTools();
  const followPointer = usePointerTracking();
  const stylus = useRef<THREE.Group>(null);
  const enclosed = mouthX !== undefined;
  const hiddenShaft = useRef<THREE.Mesh>(null);
  const latest = useRef(controls);
  latest.current = controls;
  const stylusOut = useRef(false);
  const stylusPos = useRef(0);
  const stylusHeld = useRef(false);
  const stylusRestPending = useRef(false);
  const stylusControl = useRef<ReturnType<typeof registerStylus> | null>(null);
  const active = useContext(ModelActive);

  function setStylusOut(out: boolean, feedback = false) {
    const changed = out !== stylusOut.current;
    stylusRestPending.current = changed && feedback;
    if (changed) {
      stylusOut.current = out;
      stylusControl.current?.changed();
    }
    latest.current.requestMotion?.();
  }

  useLayoutEffect(() => {
    if (!active) {
      stylusRestPending.current = false;
      return;
    }
    const control = registerStylus({
      removed: () => stylusOut.current,
      toggle: () => { if (!stylusHeld.current) setStylusOut(!stylusOut.current); },
    });
    stylusControl.current = control;
    return () => {
      stylusControl.current = null;
      control.dispose();
    };
  }, [active]);

  const onStylusDown = (e: ThreeEvent<PointerEvent>, grip = false) => {
    const slot = stylus.current?.parent;
    if (e.button > 0 || stylusHeld.current || !slot || !e.object.visible) return;
    // Only the part sticking past the slot can be grabbed.
    const hit = slot.worldToLocal(e.point.clone());
    if (hit.x < (mouthX ?? 0) && !grip) return;
    if (enclosed && slot.parent && tools.raycaster(tools.ndc(e)).intersectObject(slot.parent, true).some(other =>
      other.object.visible && other.object.parent !== stylus.current && other.distance < e.distance - 0.001)) return;
    e.stopPropagation();
    stylusHeld.current = true;
    stylusRestPending.current = false;
    latest.current.onGrab?.(true);

    const world = slot.matrixWorld.clone();
    const start = stylusPos.current;
    const scratch = new THREE.Vector3();
    const pointAt = (value: number) => scratch.copy(hit).addScaledVector(X_AXIS, (value - start) * travel).applyMatrix4(world);
    let dragged = false;
    const move = (event: PointerEvent) => {
      if (!dragged && Math.hypot(event.clientX - e.clientX, event.clientY - e.clientY) < 5) return;
      dragged = true;
      stylusPos.current = solveParam(tools, tools.ndc(event), pointAt, 0, 1);
    };
    followPointer(e.pointerId, move, (event) => {
      if (event) {
        move(event);
        setStylusOut(dragged ? stylusPos.current >= 0.5 : !stylusOut.current, true);
      }
      stylusHeld.current = false;
      latest.current.onGrab?.(false);
    });
  };

  useModelFrame((_, rawDt) => {
    const dt = Math.min(rawDt, enclosed ? 0.25 : 0.05);
    if (!stylusHeld.current) {
      const target = stylusOut.current ? 1 : 0;
      stylusPos.current = approach(stylusPos.current, target, 9, dt);
      if (stylusRestPending.current && Math.abs(target - stylusPos.current) < 0.012) {
        stylusRestPending.current = false;
        latest.current.onStylusRest?.();
      }
    }
    if (hiddenShaft.current) {
      const target = Number(stylusOut.current);
      if (!stylusHeld.current && Math.abs(stylusPos.current - target) < 0.0001) stylusPos.current = target;
      if (stylusPos.current !== target) latest.current.requestMotion?.();
      hiddenShaft.current.visible = stylusPos.current !== 0;
    }
    if (stylus.current) stylus.current.position.x = stylusPos.current * travel;
  });
  return <group ref={stylus} name={name} position={position}>
    <mesh ref={enclosed ? hiddenShaft : undefined} visible={!enclosed} geometry={shaft} material={shaftMaterial} position-x={shaftX}
      castShadow receiveShadow={enclosed} userData={{ control: "stylus" }} onPointerDown={onStylusDown} />
    <mesh geometry={grip} material={material} castShadow receiveShadow={enclosed}
      userData={{ control: "stylus" }} onPointerDown={e => onStylusDown(e, true)} />
  </group>;
}

// Screens -------------------------------------------------------------------

export function ScreenMesh({ texture, backlight, meshRef, width, height, angleLoss }: {
  texture: THREE.Texture;
  backlight: React.RefObject<number>;
  meshRef?: React.RefObject<THREE.Mesh | null>;
  width: number;
  height: number;
  angleLoss: number;
}) {
  const ownRef = useRef<THREE.Mesh>(null);
  const ref = meshRef ?? ownRef;
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }), [texture]);
  const view = useMemo(() => new THREE.Vector3(), []);
  const normal = useMemo(() => new THREE.Vector3(), []);
  useEffect(() => () => mat.dispose(), [mat]);
  useModelFrame(({ camera }) => {
    // Unlit LCD: a dark grey-green panel, brought up by the backlight.
    let b = backlight.current;
    const mesh = ref.current;
    if (angleLoss && mesh) {
      mesh.getWorldPosition(view);
      view.sub(camera.position).negate().normalize();
      normal.set(0, 0, 1).transformDirection(mesh.matrixWorld);
      b *= 1 - angleLoss * (1 - THREE.MathUtils.smoothstep(view.dot(normal), 0, 0.7));
    }
    mat.color.setRGB(0.035 + 0.965 * b, 0.04 + 0.96 * b, 0.038 + 0.962 * b);
  });
  return (
    <mesh {...staticTransform} ref={ref} material={mat} rotation={[-Math.PI / 2, 0, 0]}>
      <planeGeometry args={[width, height]} />
    </mesh>
  );
}

/** Screen window: a matte black frame, the pixel-crisp LCD, and an additive glass layer that only adds reflections. */
export function ScreenAssembly({
  texture,
  backlight,
  meshRef,
  frame,
  glass,
  width = SCREEN_W,
  height = SCREEN_H,
  border = 0.25,
  verticalBorder = border,
  frameRadius = 0.12,
  apertureRadius,
  glassOverhang = 0,
  activeArea,
  angleLoss = 0,
}: {
  texture: THREE.Texture;
  backlight: React.RefObject<number>;
  meshRef?: React.RefObject<THREE.Mesh | null>;
  frame: THREE.Material;
  glass: THREE.Material;
  width?: number;
  height?: number;
  border?: number;
  verticalBorder?: number;
  frameRadius?: number;
  apertureRadius?: number;
  glassOverhang?: number;
  activeArea?: { width: number; height: number; offsetZ: number };
  angleLoss?: number;
}) {
  const frameWidth = width + border * 2;
  const frameHeight = height + verticalBorder * 2;
  const frameGeo = useMemo(() => {
    const shape = roundedRectShape(frameWidth, frameHeight, frameRadius);
    if (apertureRadius) shape.holes.push(roundedRectShape(width, height, apertureRadius));
    return new THREE.ShapeGeometry(shape, 6);
  }, [frameWidth, frameHeight, frameRadius, apertureRadius, width, height]);
  const glassGeo = useMemo(() => glassOverhang ? new THREE.ShapeGeometry(
    roundedRectShape(frameWidth + 2 * glassOverhang, frameHeight + 2 * glassOverhang, frameRadius), 8,
  ) : null, [frameWidth, frameHeight, frameRadius, glassOverhang]);
  useEffect(() => () => frameGeo.dispose(), [frameGeo]);
  useEffect(() => () => glassGeo?.dispose(), [glassGeo]);
  return (
    <group>
      <mesh geometry={frameGeo} material={frame} rotation={[-Math.PI / 2, 0, 0]} position={[0, apertureRadius ? 0.009 : 0.002, 0]} raycast={NO_RAYCAST} receiveShadow />
      <group position={[0, 0.006, activeArea?.offsetZ ?? 0]}>
        <ScreenMesh texture={texture} backlight={backlight} meshRef={meshRef} width={activeArea?.width ?? width} height={activeArea?.height ?? height} angleLoss={angleLoss} />
      </group>
      <mesh material={glass} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, 0]} raycast={NO_RAYCAST} renderOrder={2}>
        {glassGeo ? <primitive object={glassGeo} attach="geometry" /> : <planeGeometry args={[frameWidth, frameHeight]} />}
      </mesh>
    </group>
  );
}

// Buttons -------------------------------------------------------------------

export type Press = (b: Button, e: ThreeEvent<PointerEvent>) => void;

export function FaceButton({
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
  useModelFrame((_, dt) => {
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

export function DPad({
  material,
  held,
  onButton,
  onGrab,
  position,
  size = 1.86,
  geometry,
}: {
  material: THREE.Material;
  held: ReadonlySet<Button>;
  onButton(b: Button, d: boolean, gesture?: "roll" | "cancel"): void;
  onGrab?(a: boolean): void;
  position: [number, number, number];
  size?: number;
  geometry?: THREE.BufferGeometry;
}) {
  const defaultGeometry = useMemo(() => geometry ? undefined : crossGeometry(size, size * 0.323, 0.2), [geometry, size]);
  useEffect(() => () => defaultGeometry?.dispose(), [defaultGeometry]);
  const group = useRef<THREE.Group>(null);
  const tilt = useRef({ x: 0, z: 0, y: 0 });
  const tools = usePointerTools();
  const followPointer = usePointerTracking();
  const plane = useMemo(() => new THREE.Plane(), []);

  useModelFrame((_, rawDt) => {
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
          if (cur) onButton(cur, false, "roll");
          if (next) onButton(next, true, "roll");
          cur = next;
        }
      },
      (event) => {
        if (cur) onButton(cur, false, event ? undefined : "cancel");
        onGrab?.(false);
      },
    );
  };

  return (
    <group ref={group} position={position}>
      <mesh geometry={geometry ?? defaultGeometry} material={material} castShadow onPointerDown={onDown} />
    </group>
  );
}


/**
 * L / R shoulder button. It travels straight down toward the table, staying
 * parallel to the bottom case (no tilt): with the console lying flat, the
 * button's top stays level as it sinks.
 */
export function ShoulderButton({
  id,
  position,
  geometry,
  material,
  held,
  press,
  travel = 0.09,
}: {
  id: Button;
  /** Centre of the button at rest. */
  position: [number, number, number];
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  held: boolean;
  press: Press;
  /** Front-to-back size of the button (kept for callers; unused by the straight travel). */
  depth?: number;
  /** Forward travel into the shell at full press, cm. */
  travel?: number;
}) {
  const mesh = useRef<THREE.Mesh>(null);
  const off = useRef(0);
  const [x, y, z] = position;
  useModelFrame((_, dt) => {
    off.current = approach(off.current, held ? 1 : 0, held ? 45 : 28, Math.min(dt, 0.05));
    // Shoulder buttons slide straight into the shell, parallel to the table when the console lies flat.
    if (mesh.current) mesh.current.position.z = z + off.current * travel;
  });
  return (
    <mesh
      ref={mesh}
      geometry={geometry}
      material={material}
      position={[x, y, z]}
      castShadow
      userData={{ button: id }}
      onPointerDown={(e) => press(id, e)}
    />
  );
}
