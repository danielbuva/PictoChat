import { ModelActive, useModelFrame } from "./modelActivity";
import { type ThreeEvent } from "@react-three/fiber";
import { useContext, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { positionStylus, stylusTip } from "../stylusPointer";
import { solveParam, usePointerTools, usePointerTracking } from "../pointer";
import { registerStylus } from "../stylus";
import type { ConsoleModelProps } from "../types";
import type { Button } from "../../os/types";
import { SCREEN_W, SCREEN_H } from "../dims";
import { crossGeometry, roundedRectShape } from "../geometry";
import { prefersReducedMotion, spring, stepSpring } from "../../motion/tokens";
import { MOTION_EPSILON, staticTransform } from "../sceneMotion";

export { solveParam, usePointerTools, usePointerTracking };

export const NO_RAYCAST = () => null;

// Shared helpers ------------------------------------------------------------

/** Exponential approach, frame-rate independent. */
export const approach = (cur: number, target: number, rate: number, dt: number) => {
  const remaining = target - cur;
  return Math.abs(remaining) < MOTION_EPSILON ? target : cur + remaining * (1 - Math.exp(-rate * dt));
};

/** The same model geometry slides in the silo and follows the pointer when free. */
export function SlidingStylus({ controls, travel, mouthX, grip, shaft, material, shaftMaterial = material, position, name }: {
  controls: ConsoleModelProps;
  travel: number;
  mouthX: number;
  grip: THREE.BufferGeometry;
  shaft: THREE.BufferGeometry;
  material: THREE.Material;
  shaftMaterial?: THREE.Material;
  position?: [number, number, number];
  name?: string;
}) {
  const tools = usePointerTools();
  const followPointer = usePointerTracking();
  const stylus = useRef<THREE.Group>(null);
  const pointer = useRef<THREE.Group>(null);
  const hiddenShaft = useRef<THREE.Mesh>(null);
  const silo = useRef<THREE.Mesh>(null);
  const hint = useRef<THREE.Mesh>(null);
  const hintMaterial = useRef<THREE.MeshBasicMaterial>(null);
  const latest = useRef(controls);
  latest.current = controls;
  const stylusOut = useRef(false);
  const travelSpring = useRef({ x: 0, v: 0 });
  const stylusHeld = useRef(false);
  const hovered = useRef(false);
  const stylusRestPending = useRef(false);
  const stylusControl = useRef<ReturnType<typeof registerStylus> | null>(null);
  const active = useContext(ModelActive);
  const tip = useMemo(() => stylusTip(shaft), [shaft]);
  const placePointer = useMemo(positionStylus, []);

  function setStylusOut(out: boolean) {
    if (out !== stylusOut.current) {
      stylusOut.current = out;
      stylusRestPending.current = true;
      stylusControl.current?.changed();
    }
    latest.current.requestMotion?.();
  }

  useLayoutEffect(() => {
    if (!active) {
      stylusRestPending.current = false;
      return;
    }
    const input = latest.current.stylusPointer;
    const control = registerStylus({
      removed: () => stylusOut.current,
      toggle: () => { if (!stylusHeld.current) setStylusOut(!stylusOut.current); },
    });
    stylusControl.current = control;
    return () => {
      hovered.current = false;
      input.following(false);
      input.setCursor("");
      stylusControl.current = null;
      control.dispose();
    };
  }, [active]);

  const isExposed = (e: ThreeEvent<PointerEvent>, slot: THREE.Object3D) => !slot.parent ||
    !tools.raycaster(tools.ndc(e)).intersectObject(slot.parent, true).some(other =>
      other.object.visible && other.object.parent !== stylus.current && other.distance < e.distance - 0.001);

  function hover(over: boolean) {
    hovered.current = over;
    latest.current.requestMotion?.();
  }

  const onStylusDown = (e: ThreeEvent<PointerEvent>, isGrip = false) => {
    const slot = stylus.current?.parent;
    if (e.button > 0 || stylusHeld.current || !slot || !stylus.current?.visible || !e.object.visible) return;
    const hit = slot.worldToLocal(e.point.clone());
    const mouth = (position?.[0] ?? 0) + mouthX;
    if (hit.x < mouth && !isGrip || !isExposed(e, slot)) return;
    e.stopPropagation();
    stylusHeld.current = true;
    latest.current.onGrab?.(true);

    const world = slot.matrixWorld.clone();
    const start = travelSpring.current.x;
    const point = new THREE.Vector3();
    const pointAt = (value: number) => point.copy(hit).setX(hit.x + (value - start) * travel).applyMatrix4(world);
    let dragged = false;
    const move = (event: PointerEvent) => {
      if (!dragged && Math.hypot(event.clientX - e.clientX, event.clientY - e.clientY) < 5) return;
      dragged = true;
      travelSpring.current.x = solveParam(tools, tools.ndc(event), pointAt, 0, 1);
      travelSpring.current.v = 0;
      latest.current.requestMotion?.();
    };
    followPointer(e.pointerId, move, (event) => {
      if (event) {
        move(event);
        setStylusOut(dragged ? travelSpring.current.x >= 0.5 : !stylusOut.current);
      }
      stylusHeld.current = false;
      latest.current.onGrab?.(false);
      latest.current.requestMotion?.();
    });
  };

  const onSiloDown = (event: ThreeEvent<PointerEvent>) => {
    const slot = stylus.current?.parent;
    if (event.button > 0 || !silo.current?.visible || !slot || !isExposed(event, slot)) return;
    event.stopPropagation();
    latest.current.onGrab?.(true);
    followPointer(event.pointerId, () => {}, (up) => {
      latest.current.onGrab?.(false);
      if (up && Math.hypot(up.clientX - event.clientX, up.clientY - event.clientY) < 8) setStylusOut(false);
    });
  };

  useModelFrame(({ camera }, dt) => {
    const part = stylus.current;
    const pen = pointer.current;
    if (!part?.parent || !pen) return;
    const p = latest.current;
    const input = p.stylusPointer;
    const target = Number(stylusOut.current);
    const motion = travelSpring.current;
    if (!stylusHeld.current) {
      if (prefersReducedMotion()) Object.assign(motion, { x: target, v: 0 });
      else if (motion.x !== target || motion.v) stepSpring(motion, target, spring.stylus, dt);
      if (motion.x < 0) Object.assign(motion, { x: 0, v: 0 });
      if (motion.x !== target || motion.v) p.requestMotion?.();
      if (stylusRestPending.current && Math.abs(motion.x - target) < 0.004) {
        stylusRestPending.current = false;
        p.onStylusRest?.(!!target);
      }
    }
    const free = !!target && !stylusHeld.current && Math.abs(motion.x - 1) < 0.004;
    if (free) Object.assign(motion, { x: 1, v: 0 });
    part.position.x = motion.x * travel + (position?.[0] ?? 0);
    part.visible = !free;
    if (hiddenShaft.current) hiddenShaft.current.visible = motion.x !== 0;
    if (silo.current) silo.current.visible = free;
    if (hint.current) hint.current.visible = free || hovered.current;
    if (hintMaterial.current) hintMaterial.current.opacity = hovered.current ? 0.85 : 0.48;

    input.following(free);
    pen.visible = false;
    if (free) {
      const { visible, dip, mouse } = input.sample(performance.now());
      input.setCursor(visible && mouse ? "none" : "");
      if (!visible) return;

      placePointer(pen, part.parent, camera, input.ndc, tip, dip, p.lid.current > 0.35 ? p.bottomScreenRef.current : null);
      pen.visible = true;
    } else input.setCursor(hovered.current ? "grab" : "");
  });

  const mouth: [number, number, number] = [(position?.[0] ?? 0) + mouthX + 0.02,
    (position?.[1] ?? 0) + tip.y, (position?.[2] ?? 0) + tip.z];
  const tipFacing: [number, number, number] = [0, Math.PI / 2, 0];
  return <>
    <group ref={stylus} name={name} position={position}>
      <mesh ref={hiddenShaft} visible={false} geometry={shaft} material={shaftMaterial} castShadow receiveShadow
        userData={{ control: "stylus" }} onPointerDown={onStylusDown} />
      <mesh geometry={grip} material={material} castShadow receiveShadow
        userData={{ control: "stylus" }} onPointerDown={e => onStylusDown(e, true)}
        onPointerOver={e => { if (stylus.current?.parent && isExposed(e, stylus.current.parent)) hover(true); }}
        onPointerOut={() => hover(false)} />
    </group>
    <group ref={pointer} scale={0.48} visible={false} name="Stylus pointer" userData={{ tip: tip.toArray() }}>
      <mesh geometry={shaft} material={shaftMaterial} raycast={NO_RAYCAST} />
      <mesh geometry={grip} material={material} raycast={NO_RAYCAST} />
    </group>
    <mesh ref={hint} visible={false} position={mouth} rotation={tipFacing} raycast={NO_RAYCAST}>
      <ringGeometry args={[0.19, 0.27, 24]} />
      <meshBasicMaterial ref={hintMaterial} color="#8fd9f4" side={THREE.DoubleSide} transparent depthWrite={false} toneMapped={false} />
    </mesh>
    <mesh ref={silo} visible={false} position={mouth} userData={{ control: "stylus-silo" }}
      onPointerDown={onSiloDown} onPointerOver={() => { if (silo.current?.visible) hover(true); }} onPointerOut={() => hover(false)}>
      {/* Keep the target usable when the side of the case is viewed edge-on. */}
      <sphereGeometry args={[0.36, 12, 8]} />
      <meshBasicMaterial colorWrite={false} depthWrite={false} />
    </mesh>
  </>;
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

/** Snap the small depression under reduced motion, retaining physical input. */
export function buttonTravel(state: { x: number; v: number }, target: number, dt: number) {
  if (prefersReducedMotion()) {
    state.x = target;
    state.v = 0;
  } else if (state.x !== target || state.v) stepSpring(state, target, spring.button, dt);
  return state.x;
}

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
  const off = useRef({ x: 0, v: 0 });
  useModelFrame((_, dt) => {
    if (ref.current) ref.current.position.y = position[1] - buttonTravel(off.current, Number(held), dt) * travel;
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
  const tilt = useRef({ x: { x: 0, v: 0 }, z: { x: 0, v: 0 }, y: { x: 0, v: 0 } });
  const tools = usePointerTools();
  const followPointer = usePointerTracking();
  const plane = useMemo(() => new THREE.Plane(), []);

  useModelFrame((_, dt) => {
    const t = 0.085; // rocker tilt (rad) toward the pressed arm
    const tx = (held.has("DOWN") ? t : 0) - (held.has("UP") ? t : 0);
    const tz = (held.has("LEFT") ? t : 0) - (held.has("RIGHT") ? t : 0);
    const any = held.has("UP") || held.has("DOWN") || held.has("LEFT") || held.has("RIGHT");
    if (group.current) {
      const { x, y, z } = tilt.current;
      group.current.rotation.set(buttonTravel(x, tx, dt), 0, buttonTravel(z, tz, dt));
      group.current.position.y = position[1] + buttonTravel(y, any ? -0.025 : 0, dt);
    }
  });

  const dirAt = (local: THREE.Vector3): Button | null => {
    if (Math.max(Math.abs(local.x), Math.abs(local.z)) < 0.14) return null;
    return Math.abs(local.x) > Math.abs(local.z) ? (local.x > 0 ? "RIGHT" : "LEFT") : local.z > 0 ? "DOWN" : "UP";
  };

  const onDown = (e: ThreeEvent<PointerEvent>) => {
    if (e.button > 0 || !group.current) return;
    e.stopPropagation();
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
  const off = useRef({ x: 0, v: 0 });
  const [x, y, z] = position;
  useModelFrame((_, dt) => {
    // Shoulder buttons slide straight into the shell, parallel to the table when the console lies flat.
    if (mesh.current) mesh.current.position.z = z + buttonTravel(off.current, Number(held), dt) * travel;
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
