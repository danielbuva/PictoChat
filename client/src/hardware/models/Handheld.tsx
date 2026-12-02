import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { TessellateModifier } from "three/addons/modifiers/TessellateModifier.js";
import { barrelGeometry, buttonGeometry, conformToFace, crossGeometry, faceDecal, letterTexture, luminance, profiledSlab, slabGeometry, type FaceHeight } from "../geometry";
import type { CartridgeSlotGeometry, CartridgeSlots, ConsoleModelProps, StrapAttachment } from "../types";
import { FacePrint, Indicators, Lens, Speakers } from "./details";
import { DS_DIMENSIONS, DSI_DIMENSIONS, DSI_XL_DIMENSIONS, type ClamshellDimensions } from "./dimensions";
import { DPad, FaceButton, NO_RAYCAST, ScreenAssembly, ShoulderButton, solveParam, usePointerTools, usePointerTracking, type Press } from "./parts";
import { FacePower, FrontVolumeSlider, SideVolumeButtons } from "./Switches";
import {
  dsInnerBottomHeight, dsInnerTopHeight, dsOuterBottomHeight, dsOuterTopHeight,
  dsiInnerBottomHeight, dsiInnerTopHeight, dsiOuterBottomHeight, dsiOuterTopHeight,
  dsiXLInnerBottomHeight, dsiXLInnerTopHeight, dsiXLOuterBottomHeight, dsiXLOuterTopHeight,
  PARTING_BEVEL, screenSeat,
} from "./surfaces";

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

/**
 * The original DS's centre hinge, measured from photos: five alternating knuckles
 * about 6.7 cm across, the rest of the lid's rear edge is plain. [x0, x1, owner]
 */
const DS_KNUCKLES: Array<[number, number, "lid" | "base"]> = [
  [-3.36, -2.78, "lid"], [-2.74, -0.06, "base"], [-0.02, 2.2, "lid"], [2.24, 2.74, "base"], [2.78, 3.3, "lid"],
];
/** Raised plates on the original's face: left controls, screen surround, right controls (x centre, width). */
const DS_PLATES: Array<[number, number]> = [[-5.62, 3.1], [0, 7.6], [5.62, 3.1]];
const DS_PLATE_Z: [number, number] = [0.45, 6.5];
/** Height of the original's face plates above the front strip. */
const DS_DECK = 0.07;

function Handheld(p: ConsoleModelProps & { dims: ClamshellDimensions; original?: boolean; xl?: boolean }) {
  const { dims, original = false, xl = false } = p;
  const { width, depth, baseThickness, lidThickness, hingeRadius: r, screenWidth, topScreenZ, bottomScreenZ } = dims;
  const halfLid = lidThickness / 2;
  const front = depth - r;
  const baseTop = -halfLid;
  const sideY = baseTop - baseThickness * 0.5;
  const lidWidth = original ? width - 0.1 : width;
  // DSi positions are measured from photos; the XL uses the same layout scaled to its size.
  const sx = xl ? 16.1 / 13.7 : 1;
  const sz = xl ? 9.14 / 7.49 : 1;
  // DSi family: the lid's slab stops in front of the hinge barrel, which stays visible (photos).
  const lidRear = original ? 0 : r * 0.75;
  const lidDepth = front - lidRear;
  const lidCentre = (front + lidRear) / 2;
  const baseCentre = depth / 2 - r;
  const lower = baseThickness * 0.64;
  const lip = original ? 0.55 : xl ? 0.42 : 0.34;
  const innerTop = original ? dsInnerTopHeight : xl ? dsiXLInnerTopHeight : dsiInnerTopHeight;
  const innerBottom = original ? dsInnerBottomHeight : xl ? dsiXLInnerBottomHeight : dsiInnerBottomHeight;
  const outerTop = original ? dsOuterTopHeight : xl ? dsiXLOuterTopHeight : dsiOuterTopHeight;
  const outerBottom = original ? dsOuterBottomHeight : xl ? dsiXLOuterBottomHeight : dsiOuterBottomHeight;
  // The lid's inside-facing feature group turns 180° about X at the screen centre.
  const lidFace = useMemo<FaceHeight>(() => (x, z) => innerTop(x, topScreenZ - z), [innerTop, topScreenZ]);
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
      base: plastic(original ? p.colors.lower ?? new THREE.Color(inner).multiplyScalar(0.69).getStyle() : inner, 0.70),
      // The sloped chin of the original's screen surround catches less light.
      chin: plastic(new THREE.Color(inner).multiplyScalar(0.84).getStyle(), 0.62),
      recess: plastic(new THREE.Color(inner).multiplyScalar(0.94).getStyle(), 0.82),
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
  }, [inner, shell, buttons, metalness, original, xl, p.colors.lower]);

  useEffect(() => () => {
    const { letters, ...materials } = mats;
    Object.values(materials).forEach((mat) => mat.dispose());
    Object.values(letters).forEach((mat) => {
      mat.map?.dispose();
      mat.dispose();
    });
  }, [mats]);

  const faceSide = original ? 5.62 : 5.17 * sx;
  const dpadZ = original ? 3.5 : 2.82 * sz;
  const actionZ = original ? 3.36 : 2.6 * sz;
  const faceSpacing = original ? 0.76 : 0.75 * sx;
  const smallZ = original ? 0.97 : 5.1 * sz;
  const smallX = original ? faceSide : 4.22 * sx;
  const dpadSize = original ? 2.05 : 1.84 * sx;
  const dsPlateCentre = (DS_PLATE_Z[0] + DS_PLATE_Z[1]) / 2;
  const bottomSupportZ = original ? bottomScreenZ : bottomScreenZ + 0.28 * sz;
  const ovalZ = front - 0.7;

  const geo = useMemo(() => {
    const base = { w: width, d: depth, rRear: original ? 0.42 : 0.30, rFront: original ? 0.62 : xl ? 0.42 : 0.34 };
    const cover = { w: lidWidth, d: lidDepth, rRear: original ? 0.30 : 0.28, rFront: original ? 0.50 : base.rFront };
    const baseShape = (height: FaceHeight) => (u: number, v: number) => height(u * width / 2, baseCentre + v * depth / 2);
    const lidShape = (height: FaceHeight) => (u: number, v: number) => height(u * lidWidth / 2, lidCentre + v * lidDepth / 2);
    const plateDepth = DS_PLATE_Z[1] - DS_PLATE_Z[0];
    const faceRadius = original ? 0.32 : 0.37 * sx;
    const rings = FACE.map(([, dx, dz]) => conformToFace(
      new THREE.RingGeometry(faceRadius - 0.008, faceRadius + 0.052, 32).rotateX(-Math.PI / 2),
      innerBottom, faceSide + dx * faceSpacing, actionZ + dz * faceSpacing,
    ));
    return {
      base: profiledSlab({ ...base, t: lower, bevelBottom: original ? 0.22 : 0.16, bevelTop: PARTING_BEVEL, bottom: baseShape(outerBottom) }),
      face: profiledSlab({ ...base, t: baseThickness - lower, bevelBottom: PARTING_BEVEL, bevelTop: PARTING_BEVEL, top: baseShape(innerBottom) }),
      outer: profiledSlab({ ...cover, t: lidThickness - lip, bevelBottom: PARTING_BEVEL, bevelTop: original ? 0.20 : 0.15, top: lidShape(outerTop) }),
      inner: profiledSlab({ ...cover, t: lip, bevelBottom: PARTING_BEVEL, bevelTop: PARTING_BEVEL, bottom: lidShape(innerTop) }),
      barrel: barrelGeometry(r - 0.018, barrelLength, 0.05, 0.05),
      knuckle: barrelGeometry(r, knobLength, 0.15, 0.15),
      pin: new THREE.CylinderGeometry(r * 0.61, r * 0.61, width - 0.32, 22).rotateZ(Math.PI / 2),
      shoulder: profiledSlab({ w: original ? 2.55 : 2.24, d: 0.64, t: baseThickness * 0.56, rRear: 0.24, rFront: 0.22, bevelBottom: 0.15, bevelTop: 0.15 }),
      faceButton: buttonGeometry(faceRadius, 0.25, 0.018, 0.052),
      rings,
      smallButton: slabGeometry(original ? 0.96 : 0.47, original ? 0.33 : 0.30, 0.22, 0.14, 0.14, 0.05),
      plates: original ? DS_PLATES.map(([x, w]) => profiledSlab({
        w, d: plateDepth, t: 0.12, rRear: 0.24, rFront: 0.24, bevelBottom: PARTING_BEVEL, bevelTop: 0.045,
        offset: (dx, dz) => innerBottom(x + dx, dsPlateCentre + dz),
      })) : [],
      knuckles: original ? DS_KNUCKLES.map(([a, b]) => barrelGeometry(0.55, b - a, 0.06, 0.06)) : [],
      oval: original ? conformToFace(new THREE.CircleGeometry(1.25, 40).rotateX(-Math.PI / 2).scale(1, 1, 0.22), outerTop, 0, ovalZ) : null,
      well: original ? conformToFace(crossGeometry(dpadSize + 0.16, dpadSize * 0.323 + 0.16, 0.02), innerBottom, -faceSide, dpadZ) : null,
      chin: original ? conformToFace(screenChin(screenWidth, screenWidth * 0.75, DS_PLATE_Z[1] - bottomScreenZ - 0.14), innerBottom, 0, bottomScreenZ) : null,
      mic: original ? faceDecal(0.08, 0.26, innerBottom, -3.2, 7.28) : null,
      baseHingeSeam: original ? null : faceDecal(barrelLength, 0.025, innerBottom, 0, r + 0.03),
      smallRound: buttonGeometry(0.22 * sx, 0.22, 0.012, 0.04),
      smallRings: original ? [] : [0, 1].map((i) => conformToFace(
        new THREE.RingGeometry(0.215 * sx, 0.255 * sx, 28).rotateX(-Math.PI / 2), innerBottom, smallX, smallZ + i * 0.76 * sz,
      )),
    };
  }, [actionZ, barrelLength, baseCentre, baseThickness, bottomScreenZ, depth, dpadSize, dpadZ, dsPlateCentre, faceSide, faceSpacing, innerBottom, innerTop, knobLength,
    lidCentre, lidDepth, lidThickness, lidWidth, lip, lower, original, outerBottom, outerTop, ovalZ, r, screenWidth, smallX, smallZ, sx, sz, width, xl]);

  const bottomSeat = useMemo(() => screenSeat(innerBottom, screenWidth + (original ? 0.26 : 0.44 * sx),
    screenWidth * 0.75 + (original ? 0.26 : 1.0 * sz), 0.14, 0, bottomSupportZ), [innerBottom, screenWidth, original, sx, sz, bottomSupportZ]);
  const topSeat = useMemo(() => original ? null : screenSeat(lidFace, screenWidth + 0.44 * sx, screenWidth * 0.75 + 0.44 * sz, 0.14, 0, 0),
    [original, lidFace, screenWidth, sx, sz]);

  useEffect(() => () => Object.values(geo).flat().forEach((g) => g?.dispose()), [geo]);
  useEffect(() => () => bottomSeat.geometry.dispose(), [bottomSeat]);
  useEffect(() => () => topSeat?.geometry.dispose(), [topSeat]);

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

  const powerZ = original ? 1.02 : 5.8 * sz;
  const powerX = original ? -faceSide : -4.38 * sx;
  const legend = luminance(inner) > 0.35 ? "#56555b" : "#acaaac";
  const angleLoss = original ? 0.65 : xl ? 0.12 : 0.55;
  const screen = {
    backlight: p.backlight, width: screenWidth, height: screenWidth * 0.75, angleLoss,
    border: original ? 0.13 : 0.08, frame: mats.bezel, glass: mats.glass,
  };
  const deck = original ? DS_DECK : 0;

  return (
    <group ref={root} name={original ? "Original DS" : xl ? "DSi XL" : "DSi"}>
      <mesh geometry={geo.base} material={mats.base} position={[0, baseTop - baseThickness + lower / 2, baseCentre]} castShadow receiveShadow />
      <mesh geometry={geo.face} material={mats.face} position={[0, baseTop - (baseThickness - lower) / 2, baseCentre]} castShadow receiveShadow />
      {original && DS_PLATES.map(([x], i) => (
        <mesh key={x} geometry={geo.plates[i]} material={mats.face} position={[x, baseTop + deck - 0.06, dsPlateCentre]} castShadow receiveShadow />
      ))}
      <group position={[0, baseTop + deck, 0]}>
        {geo.chin && (
          <mesh geometry={geo.chin} material={mats.chin} position={[0, 0.003, bottomScreenZ]} raycast={NO_RAYCAST} receiveShadow />
        )}
        <mesh geometry={bottomSeat.geometry} material={original ? mats.bezel : mats.face} position={[0, bottomSeat.supportY, bottomSupportZ]} castShadow receiveShadow />
        {geo.baseHingeSeam && (
          <mesh geometry={geo.baseHingeSeam} position={[0, 0.004, r + 0.03]} material={mats.dark} raycast={NO_RAYCAST} />
        )}
        {geo.well && <mesh geometry={geo.well} material={mats.dark} position={[-faceSide, -0.012, dpadZ]} raycast={NO_RAYCAST} />}
        <group position={[0, bottomSeat.screenY, bottomScreenZ]}>
          <ScreenAssembly texture={p.bottomTexture} meshRef={p.bottomScreenRef} {...screen} />
        </group>
        <DPad material={mats.buttons} held={p.held} onButton={p.onButton} onGrab={p.onGrab} position={[-faceSide, innerBottom(-faceSide, dpadZ) - 0.068, dpadZ]} size={dpadSize} />
        {FACE.map(([id, dx, dz], i) => {
          const x = faceSide + dx * faceSpacing;
          const z = actionZ + dz * faceSpacing;
          return (
            <group key={id}>
              <mesh geometry={geo.rings[i]} material={mats.dark} position={[x, 0.006, z]} raycast={NO_RAYCAST} />
              <FaceButton id={id} position={[x, innerBottom(x, z) - 0.155, z]} geometry={geo.faceButton} material={mats.letters[id]} held={p.held.has(id)} press={press} />
            </group>
          );
        })}
        {/* Original: SELECT then START side by side above X. DSi family: START over SELECT below the buttons. */}
        {(original ? (["SELECT", "START"] as const) : (["START", "SELECT"] as const)).map((id, i) => {
          const x = original ? smallX + (i - 0.5) * 1.15 : smallX;
          const z = original ? smallZ : smallZ + i * 0.76 * sz;
          return original ? (
            <FaceButton key={id} id={id} position={[x, innerBottom(x, z) - 0.043, z]} geometry={geo.smallButton} material={mats.buttons} held={p.held.has(id)} press={press} travel={0.055} />
          ) : (
            // DSi: small round buttons, labels printed to their right
            <group key={id}>
              <mesh geometry={geo.smallRings[i]} material={mats.dark} position={[x, 0.004, z]} raycast={NO_RAYCAST} />
              <FaceButton id={id} position={[x, innerBottom(x, z) - 0.12, z]} geometry={geo.smallRound} material={mats.buttons} held={p.held.has(id)} press={press} travel={0.05} />
              <FacePrint text={id} position={[x + 0.3 * sx + 0.37, 0.009, z]} color={legend} width={0.73} surface={innerBottom} />
            </group>
          );
        })}
        <FacePower position={[powerX, innerBottom(powerX, powerZ) + 0.006, powerZ]} kind={original ? "wide" : "round"} material={mats.buttons} controls={p} />
        {!original && <FacePrint text="POWER" position={[powerX - 0.4 * sx - 0.39, 0.009, powerZ]} color={legend} width={0.77} surface={innerBottom} />}
      </group>
      {geo.mic && (
        // The front strip below the plates: microphone ("MIC.") left, the two LED slits right.
        <group position={[0, baseTop, 0]}>
          <mesh geometry={geo.mic} position={[-3.2, 0.006, 7.28]} material={mats.dark} raycast={NO_RAYCAST} />
          <FacePrint text="MIC." position={[-2.9, 0.007, 7.31]} color={legend} width={0.42} height={0.17} surface={innerBottom} />
          <Indicators position={[2.9, 0.004, 7.28]} original powered={p.powered} asleep={p.asleep} wireless={p.wireless} surface={innerBottom} />
        </group>
      )}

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
          geometry={geo.shoulder} material={original ? mats.base : mats.hinge} held={p.held.has(id)} press={press} />
      ))}

      {original ? DS_KNUCKLES.map(([a, b, owner], i) => owner === "base" && (
        <group key={a} position={[(a + b) / 2, 0, 0]}>
          <mesh geometry={geo.knuckles[i]} material={mats.face} castShadow receiveShadow />
          {/* the knuckle's foot on the base */}
          <mesh position={[0, baseTop / 2, -0.26]} material={mats.face} castShadow receiveShadow>
            <boxGeometry args={[b - a - 0.04, -baseTop, 0.52]} />
          </mesh>
        </group>
      )) : (
        <>
          <mesh geometry={geo.pin} material={mats.dark} raycast={NO_RAYCAST} />
          {[-knobX, knobX].map((x) => (
            <mesh key={x} geometry={geo.knuckle} material={mats.face} position={[x, 0, 0]} castShadow receiveShadow />
          ))}
        </>
      )}
      {!original && (
        <Indicators position={[-width / 2 + 0.55 * sx, Math.sin(0.45) * r, Math.cos(0.45) * r]} original={false} powered={p.powered} asleep={p.asleep} wireless={p.wireless} />
      )}

      <group ref={lid} name="Console lid" userData={{ maxOpenAngle: maxAngle }} rotation={[-maxAngle * p.lid.current, 0, 0]} onPointerDown={dragLid}>
        <mesh geometry={geo.outer} material={mats.outer} position={[0, lip / 2, lidCentre]} castShadow receiveShadow />
        <mesh geometry={geo.inner} material={mats.face} position={[0, -halfLid + lip / 2, lidCentre]} castShadow receiveShadow />
        {original ? (
          DS_KNUCKLES.map(([a, b, owner], i) => owner === "lid" && (
            <mesh key={a} geometry={geo.knuckles[i]} material={mats.face} position={[(a + b) / 2, 0, 0]} castShadow receiveShadow />
          ))
        ) : (
          <mesh geometry={geo.barrel} material={mats.face} castShadow receiveShadow />
        )}
        {geo.oval && (
          // the oval finger recess at the front of the closed lid
          <mesh geometry={geo.oval} position={[0, halfLid + 0.004, ovalZ]} material={mats.chin} raycast={NO_RAYCAST} />
        )}
        <group position={[0, -halfLid, topScreenZ]} rotation={[Math.PI, 0, 0]}>
          {topSeat && <mesh geometry={topSeat.geometry} material={mats.face} position={[0, topSeat.supportY, 0]} castShadow receiveShadow />}
          <group position={[0, topSeat?.screenY ?? lidFace(0, 0) + 0.004, 0]}>
            <ScreenAssembly texture={p.topTexture} {...screen} border={original ? 0.68 : screen.border} frame={original ? mats.dark : screen.frame} />
          </group>
          <Speakers x={original ? 5.45 : 5.1 * sx} z={topScreenZ - (original ? 2.5 : 1.9 * sz)} perforated={original} surface={lidFace} />
          {[-1, 1].flatMap((side) => (original ? [7.3, 1.17] : [6.5 * sz, 0.67 * sz]).map((z) => [side * (original ? 4.75 : 5.1 * sx), topScreenZ - z])).map(([x, z]) => (
            // the four small square rubber bumpers
            <mesh key={`${x},${z}`} position={[x, lidFace(x, z) + 0.016, z]} raycast={NO_RAYCAST}>
              <boxGeometry args={[0.3, 0.048, 0.3]} />
              {original ? <meshStandardMaterial color="#d8d8d2" roughness={0.6} transparent opacity={0.85} /> : <primitive object={mats.recess} attach="material" />}
            </mesh>
          ))}
        </group>
        {original ? null : (
          <>
            <Lens position={[0, -r * 0.92, r * 0.39]} rotation={[Math.PI - 0.37, 0, 0]} radius={xl ? 0.20 : 0.18} />
            <mesh position={[0.42, -r * 0.94, r * 0.39]} rotation={[Math.PI / 2 - 0.37, 0, 0]} material={mats.dark} raycast={NO_RAYCAST}>
              <circleGeometry args={[0.046, 16]} />
            </mesh>
            {/* outer camera: right side of the lid, near its front edge (DSi manual, back view) */}
            <Lens position={[4.97 * sx, halfLid + outerTop(4.97 * sx, front - 1.4 * sz), front - 1.4 * sz]} radius={xl ? 0.30 : 0.27} outer flush />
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

/** The original's sloped screen surround: narrow at the top, a wide chin toward the front. */
function screenChin(w: number, h: number, front: number) {
  const shape = new THREE.Shape();
  // Shape +Y becomes -Z (toward the hinge) once laid flat, so the chin is at -Y.
  const top = h / 2 + 0.18;
  const bottom = -front;
  shape.moveTo(-w / 2 - 0.22, top);
  shape.lineTo(w / 2 + 0.22, top);
  shape.lineTo(w / 2 + 0.62, bottom);
  shape.lineTo(-w / 2 - 0.62, bottom);
  shape.closePath();
  const hole = new THREE.Path();
  hole.moveTo(-w / 2 - 0.1, -h / 2 - 0.1);
  hole.lineTo(-w / 2 - 0.1, h / 2 + 0.1);
  hole.lineTo(w / 2 + 0.1, h / 2 + 0.1);
  hole.lineTo(w / 2 + 0.1, -h / 2 - 0.1);
  hole.closePath();
  shape.holes.push(hole);
  const geometry = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
  const tessellated = new TessellateModifier(0.23, 10).modify(geometry);
  geometry.dispose();
  return tessellated;
}
