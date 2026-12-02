import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { barrelGeometry, buttonGeometry, letterTexture, luminance, slabGeometry } from "../geometry";
import type { CartridgeSlotGeometry, CartridgeSlots, ConsoleModelProps, StrapAttachment } from "../types";
import { FacePrint, Indicators, Lens, Speakers } from "./details";
import { DS_DIMENSIONS, DSI_DIMENSIONS, DSI_XL_DIMENSIONS, type ClamshellDimensions } from "./dimensions";
import { DPad, FaceButton, NO_RAYCAST, ScreenAssembly, ShoulderButton, solveParam, usePointerTools, usePointerTracking, type Press } from "./parts";
import { FacePower, FrontVolumeSlider, SideVolumeButtons } from "./Switches";

const X_AXIS = new THREE.Vector3(1, 0, 0);
const FACE = [["X", 0, -1], ["Y", -1, 0], ["A", 1, 0], ["B", 0, 1]] as const;
type Face = (typeof FACE)[number][0];

export const DS_STRAP_ATTACHMENT: StrapAttachment = {
  position: [3.24, -DS_DIMENSIONS.lidThickness / 2 - DS_DIMENSIONS.baseThickness * 0.57, -DS_DIMENSIONS.hingeRadius + 0.016],
  outward: [0, 0, -1],
};
export const DSI_STRAP_ATTACHMENT: StrapAttachment = {
  position: [3.26, -DSI_DIMENSIONS.lidThickness / 2 - DSI_DIMENSIONS.baseThickness * 0.54, -DSI_DIMENSIONS.hingeRadius + 0.016],
  outward: [0, 0, -1],
};
export const DSI_XL_STRAP_ATTACHMENT: StrapAttachment = {
  position: [3.82, -DSI_XL_DIMENSIONS.lidThickness / 2 - DSI_XL_DIMENSIONS.baseThickness * 0.54, -DSI_XL_DIMENSIONS.hingeRadius + 0.016],
  outward: [0, 0, -1],
};

function rearCardSlot(dims: ClamshellDimensions, depth: number, release: "pull" | "push" = "pull"): CartridgeSlotGeometry {
  return {
    position: [0, -dims.lidThickness / 2 - dims.baseThickness / 2 + 0.09, -dims.hingeRadius - 0.034],
    inward: [0, 0, 1],
    labelNormal: [0, -1, 0],
    depth,
    release,
  };
}

export const DS_CARTRIDGE_SLOTS: CartridgeSlots = {
  ds: rearCardSlot(DS_DIMENSIONS, 3.04),
  gba: {
    position: [0, -(DS_DIMENSIONS.lidThickness + DS_DIMENSIONS.baseThickness) / 2 + 0.14, DS_DIMENSIONS.depth - DS_DIMENSIONS.hingeRadius],
    inward: [0, 0, -1], labelNormal: [0, -1, 0], depth: 3.95,
  },
};
// The DSi family's card slot is spring-latched (push to release).
export const DSI_CARTRIDGE_SLOTS: CartridgeSlots = { ds: rearCardSlot(DSI_DIMENSIONS, 3.11, "push") };
export const DSI_XL_CARTRIDGE_SLOTS: CartridgeSlots = { ds: rearCardSlot(DSI_XL_DIMENSIONS, 3.12, "push") };

export function OriginalDS(props: ConsoleModelProps) {
  return <Handheld {...props} dims={DS_DIMENSIONS} original />;
}

export function DSi(props: ConsoleModelProps) {
  return <Handheld {...props} dims={DSI_DIMENSIONS} />;
}

export function DSiXL(props: ConsoleModelProps) {
  return <Handheld {...props} dims={DSI_XL_DIMENSIONS} xl />;
}

/** Eight-sided injection-moulded shell on the original DS, with broad front corner cuts. */
function chamferedShell(width: number, depth: number, thickness: number, rear: number, front: number, bevel: number) {
  const x = width / 2 - bevel;
  const z = depth / 2 - bevel;
  const shape = new THREE.Shape();
  shape.moveTo(-x + rear, -z);
  shape.lineTo(x - rear, -z);
  shape.lineTo(x, -z + rear * 0.65);
  shape.lineTo(x, z - front * 0.65);
  shape.lineTo(x - front, z);
  shape.lineTo(-x + front, z);
  shape.lineTo(-x, z - front * 0.65);
  shape.lineTo(-x, -z + rear * 0.65);
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: thickness - 2 * bevel,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 5,
  });
  return geometry.rotateX(Math.PI / 2).center();
}

function Handheld(p: ConsoleModelProps & { dims: ClamshellDimensions; original?: boolean; xl?: boolean }) {
  const { dims, original = false, xl = false } = p;
  const { width, depth, baseThickness, lidThickness, hingeRadius: r, screenWidth, topScreenZ, bottomScreenZ } = dims;
  const halfLid = lidThickness / 2;
  const front = depth - r;
  const baseTop = -halfLid;
  const sideY = baseTop - baseThickness * 0.5;
  const lidWidth = original ? width - 0.46 : width;
  const knobLength = original ? 1.85 : xl ? 1.43 : 1.22;
  const knobX = width / 2 - knobLength / 2 - 0.08;
  const barrelLength = (knobX - knobLength / 2 - 0.055) * 2;
  const root = useRef<THREE.Group>(null);
  const lid = useRef<THREE.Group>(null);
  const latest = useRef(p);
  latest.current = p;
  const follow = usePointerTracking();
  const tools = usePointerTools();
  const maxAngle = THREE.MathUtils.degToRad(dims.maxAngle);

  const { shell, inner = shell, buttons, metalness = 0 } = p.colors;
  const mats = useMemo(() => {
    const plastic = (color: string, roughness: number, clearcoat = 0) =>
      new THREE.MeshPhysicalMaterial({ color, roughness, metalness, clearcoat, clearcoatRoughness: 0.14 });
    const letters = Object.fromEntries(FACE.map(([id]) => [id,
      new THREE.MeshStandardMaterial({ map: letterTexture(id, buttons), roughness: 0.63 }),
    ])) as Record<Face, THREE.MeshStandardMaterial>;
    const hingeColor = original ? "#7e8289" : new THREE.Color(inner).multiplyScalar(0.84).getStyle();
    return {
      face: plastic(inner, original ? 0.62 : 0.71),
      base: plastic(original ? new THREE.Color(inner).multiplyScalar(0.69).getStyle() : inner, 0.70),
      outer: plastic(shell, xl ? 0.28 : 0.64, xl ? 0.84 : 0),
      hinge: new THREE.MeshStandardMaterial({ color: hingeColor, roughness: 0.53, metalness: original ? 0.40 : 0 }),
      buttons: plastic(buttons, 0.68),
      letters,
      dark: new THREE.MeshBasicMaterial({ color: "#131316" }),
      bezel: new THREE.MeshStandardMaterial({ color: original ? "#222327" : "#151518", roughness: 0.59 }),
      glass: new THREE.MeshStandardMaterial({
        color: "#000000", roughness: xl ? 0.21 : 0.13, transparent: true,
        blending: THREE.AdditiveBlending, depthWrite: false, envMapIntensity: xl ? 0.19 : 0.33,
      }),
    };
  }, [inner, shell, buttons, metalness, original, xl]);

  useEffect(() => () => {
    const { letters, ...materials } = mats;
    Object.values(materials).forEach((mat) => mat.dispose());
    Object.values(letters).forEach((mat) => {
      mat.map?.dispose();
      mat.dispose();
    });
  }, [mats]);

  const geo = useMemo(() => {
    const base = (t: number, inset: number) => original
      ? chamferedShell(width - inset, depth - inset, t, 0.26, 0.92, Math.min(0.21, t * 0.32))
      : slabGeometry(width - inset, depth - inset, t, 0.49, xl ? 0.61 : 0.58, Math.min(0.16, t * 0.31));
    const cover = (t: number, inset: number) => original
      ? chamferedShell(lidWidth - inset, front - inset, t, 0.35, 1.01, Math.min(0.21, t * 0.31))
      : slabGeometry(lidWidth - inset, front - inset, t, 0.37, xl ? 0.61 : 0.55, Math.min(0.15, t * 0.31));
    const lower = baseThickness * 0.64;
    const rearLip = original ? 0.55 : xl ? 0.42 : 0.34;
    const faceRadius = original ? 0.32 : 0.29;
    return {
      base: base(lower, 0.032),
      face: base(baseThickness - lower, 0),
      outer: cover(lidThickness - rearLip, 0),
      inner: cover(rearLip, 0.035),
      barrel: barrelGeometry(r - 0.018, barrelLength, 0.05, 0.05),
      knuckle: barrelGeometry(r, knobLength, 0.15, 0.15),
      pin: new THREE.CylinderGeometry(r * 0.61, r * 0.61, width - 0.32, 22).rotateZ(Math.PI / 2),
      shoulder: slabGeometry(original ? 2.55 : 2.24, 0.64, baseThickness * 0.56, 0.24, 0.22, 0.15),
      faceButton: buttonGeometry(faceRadius, 0.25, 0.018, 0.052),
      ring: new THREE.RingGeometry(faceRadius - 0.008, faceRadius + 0.052, 32).rotateX(-Math.PI / 2),
      smallButton: slabGeometry(original ? 0.61 : 0.47, 0.30, 0.22, 0.14, 0.14, 0.05),
    };
  }, [baseThickness, barrelLength, depth, front, knobLength, lidThickness, lidWidth, original, r, width, xl]);

  useEffect(() => () => Object.values(geo).forEach((g) => g.dispose()), [geo]);

  useFrame(() => {
    if (lid.current) lid.current.rotation.x = -maxAngle * Math.min(p.lid.current, 1);
  });

  const press: Press = (button, e) => {
    if (e.button > 0) return;
    e.stopPropagation();
    latest.current.onButton(button, true);
    latest.current.onGrab?.(true);
    follow(e.pointerId, () => {}, () => {
      latest.current.onButton(button, false);
      latest.current.onGrab?.(false);
    });
  };

  const dragLid = (e: ThreeEvent<PointerEvent>) => {
    if (e.button > 0 || !root.current || !lid.current) return;
    e.stopPropagation();
    const start = p.lid.current;
    const point = lid.current.worldToLocal(e.point.clone());
    const world = root.current.matrixWorld.clone();
    const pointAt = (v: number) => point.clone().applyAxisAngle(X_AXIS, -maxAngle * v).applyMatrix4(world);
    let value = start;
    let dragging = false;
    latest.current.onGrab?.(true);
    follow(e.pointerId, (event) => {
      if (!dragging) {
        if (Math.hypot(event.clientX - e.clientX, event.clientY - e.clientY) < 5) return;
        dragging = true;
        latest.current.onLidDrag?.("start", value);
      }
      value = solveParam(tools, tools.ndc(event), pointAt, Math.max(0, value - 0.27), Math.min(1, value + 0.27));
      latest.current.onLidDrag?.("move", value);
    }, (event) => {
      latest.current.onGrab?.(false);
      if (dragging) latest.current.onLidDrag?.(event ? "end" : "cancel", value);
      else if (event && start < 0.1) latest.current.onLidToggle();
    });
  };

  const faceSide = original ? 5.05 : xl ? 6.07 : 5.07;
  const dpadZ = original ? 4.43 : xl ? 3.47 : 3.11;
  const actionZ = original ? 4.02 : xl ? 3.41 : 3.01;
  const faceSpacing = original ? 0.69 : 0.61;
  const smallZ = original ? 2.23 : xl ? 5.38 : 4.79;
  const powerZ = original ? 2.14 : xl ? 6.42 : 5.69;
  const smallX = faceSide + (original ? 0 : 0.42);
  const legend = luminance(inner) > 0.35 ? "#56555b" : "#acaaac";
  const angleLoss = original ? 0.65 : xl ? 0.12 : 0.55;
  const screen = {
    backlight: p.backlight, width: screenWidth, height: screenWidth * 0.75, angleLoss,
    border: original ? 0.19 : 0.16, frame: mats.bezel, glass: mats.glass,
  };
  const lower = baseThickness * 0.64;
  const lip = original ? 0.55 : xl ? 0.42 : 0.34;

  return (
    <group ref={root} name={original ? "Original DS" : xl ? "DSi XL" : "DSi"}>
      <mesh geometry={geo.base} material={mats.base} position={[0, baseTop - baseThickness + lower / 2, depth / 2 - r]} castShadow receiveShadow />
      <mesh geometry={geo.face} material={mats.face} position={[0, baseTop - (baseThickness - lower) / 2, depth / 2 - r]} castShadow receiveShadow />
      <group position={[0, baseTop, 0]}>
        <group position={[0, 0.006, bottomScreenZ]}>
          <ScreenAssembly texture={p.bottomTexture} meshRef={p.bottomScreenRef} {...screen} />
        </group>
        <DPad material={mats.buttons} held={p.held} onButton={p.onButton} onGrab={p.onGrab} position={[-faceSide, -0.068, dpadZ]} size={original ? 1.85 : 1.66} />
        {FACE.map(([id, dx, dz]) => {
          const x = faceSide + dx * faceSpacing;
          const z = actionZ + dz * faceSpacing;
          return (
            <group key={id}>
              <mesh geometry={geo.ring} material={mats.dark} position={[x, 0.006, z]} raycast={NO_RAYCAST} />
              <FaceButton id={id} position={[x, -0.155, z]} geometry={geo.faceButton} material={mats.letters[id]} held={p.held.has(id)} press={press} />
            </group>
          );
        })}
        {(["START", "SELECT"] as const).map((id, i) => {
          const x = original ? smallX + (i - 0.5) * 0.98 : smallX;
          const z = original ? smallZ : smallZ + i * 0.55;
          return (
            <group key={id}>
              <FaceButton id={id} position={[x, -0.043, z]} geometry={geo.smallButton} material={mats.buttons} held={p.held.has(id)} press={press} travel={0.055} />
              <FacePrint text={id} position={original ? [x, 0.009, z - 0.25] : [x - 0.61, 0.009, z]} color={legend} width={0.73} />
            </group>
          );
        })}
        {original && (
          // Microphone: just left of the bottom screen's front corner, printed "MIC."
          <group position={[-screenWidth / 2 - 0.55, 0.008, bottomScreenZ + screenWidth * 0.375 + 0.15]}>
            <mesh rotation={[-Math.PI / 2, 0, 0]} material={mats.dark} raycast={NO_RAYCAST}>
              <planeGeometry args={[0.07, 0.17]} />
            </mesh>
            <FacePrint text="MIC." position={[0.32, 0.001, 0.02]} color={legend} width={0.42} height={0.17} />
          </group>
        )}
        <FacePower position={[-faceSide, 0.006, powerZ]} kind={original ? "wide" : "round"} material={mats.buttons} controls={p} />
        <FacePrint text="POWER" position={[-faceSide, 0.009, powerZ + (original ? -0.33 : 0.34)]} color={legend} width={0.77} />
      </group>

      {original ? (
        <>
          <FrontVolumeSlider position={[-width / 2 + 2.10, sideY + 0.12, front]} material={mats.buttons} controls={p} />
          <Port position={[0, sideY + 0.14, front]} width={6.0} height={0.38} />
        </>
      ) : (
        <>
          <SideVolumeButtons position={[-width / 2, sideY + 0.035, 2.01]} material={mats.buttons} controls={p} />
          <group position={[width / 2, sideY, front - 2.44]} rotation={[0, Math.PI / 2, 0]}>
            <Port position={[0, 0, 0]} width={2.65} height={0.38} />
            <mesh position={[0.07, 0, 0.026]} material={mats.hinge} raycast={NO_RAYCAST}>
              <boxGeometry args={[2.32, 0.27, 0.047]} />
            </mesh>
            <mesh position={[-0.99, 0, 0.05]} material={mats.dark} raycast={NO_RAYCAST}>
              <boxGeometry args={[0.32, 0.09, 0.018]} />
            </mesh>
          </group>
        </>
      )}
      <mesh position={[original ? 4.74 : 0, sideY + 0.075, front + 0.006]} material={mats.dark} raycast={NO_RAYCAST}>
        <circleGeometry args={[0.168, 24]} />
      </mesh>
      {original && (
        <mesh position={[4.18, sideY + 0.075, front + 0.006]} material={mats.dark} raycast={NO_RAYCAST}>
          <planeGeometry args={[0.24, 0.2]} />
        </mesh>
      )}
      <group rotation={[0, Math.PI, 0]} position={[0, sideY, -r]}>
        <Port position={[0, 0.09, 0]} width={3.9} height={0.25} />
        <Port position={[2.88, 0.11, 0]} width={0.86} height={0.31} />
      </group>
      {(["L", "R"] as const).map((id, i) => (
        <ShoulderButton key={id} id={id} position={[(i * 2 - 1) * (width / 2 - 1.43), sideY, -r + 0.27]} depth={0.64}
          geometry={geo.shoulder} material={mats.hinge} held={p.held.has(id)} press={press} />
      ))}

      <mesh geometry={geo.pin} material={mats.dark} raycast={NO_RAYCAST} />
      {[-knobX, knobX].map((x) => (
        <mesh key={x} geometry={geo.knuckle} material={original ? mats.hinge : mats.face} position={[x, 0, 0]} castShadow receiveShadow />
      ))}
      <Indicators position={original ? [width / 2 - 1.72, sideY + 0.27, front] : [-width / 2 + 0.37, r * 0.94, r * 0.33]}
        original={original} powered={p.powered} asleep={p.asleep} wireless={p.wireless} />

      <group ref={lid} rotation={[-maxAngle * p.lid.current, 0, 0]} onPointerDown={dragLid}>
        <mesh geometry={geo.outer} material={mats.outer} position={[0, lip / 2, front / 2]} castShadow receiveShadow />
        <mesh geometry={geo.inner} material={mats.face} position={[0, -halfLid + lip / 2, front / 2]} castShadow receiveShadow />
        <mesh geometry={geo.barrel} material={original ? mats.hinge : mats.face} castShadow receiveShadow />
        <group position={[0, -halfLid - 0.004, topScreenZ]} rotation={[Math.PI, 0, 0]}>
          <ScreenAssembly texture={p.topTexture} {...screen} />
          <Speakers x={original ? 5.05 : xl ? 5.86 : 4.8} z={original ? 0.20 : -0.1} perforated={original} />
        </group>
        {original ? null : (
          <>
            <Lens position={[0, -r * 0.92, r * 0.39]} rotation={[Math.PI - 0.37, 0, 0]} radius={xl ? 0.20 : 0.18} />
            <mesh position={[0.42, -r * 0.94, r * 0.39]} rotation={[Math.PI / 2 - 0.37, 0, 0]} material={mats.dark} raycast={NO_RAYCAST}>
              <circleGeometry args={[0.046, 16]} />
            </mesh>
            {/* outer camera: right side of the lid, near its front edge (DSi manual, back view) */}
            <Lens position={[width / 2 - 1.11, halfLid, front - 1.09]} radius={xl ? 0.30 : 0.27} outer />
          </>
        )}
      </group>
    </group>
  );
}

function Port({ position, width, height }: { position: [number, number, number]; width: number; height: number }) {
  return (
    <mesh position={position} raycast={NO_RAYCAST}>
      <boxGeometry args={[width, height, 0.055]} />
      <meshStandardMaterial color="#171719" roughness={0.76} />
    </mesh>
  );
}
