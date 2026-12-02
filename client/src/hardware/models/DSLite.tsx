import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { TessellateModifier } from "three/addons/modifiers/TessellateModifier.js";
import type { Button } from "../../os/types";
import type { CartridgeSlots, ConsoleModelProps, StrapAttachment } from "../types";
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
} from "../dims";
import {
  barrelGeometry,
  buttonGeometry,
  canvasTexture,
  conformToFace,
  faceDecal,
  glowTexture,
  letterTexture,
  luminance,
  profiledSlab,
  surfaceNoise,
} from "../geometry";
import { approach, DPad, FaceButton, NO_RAYCAST, ScreenAssembly, ShoulderButton, solveParam, usePointerTools, usePointerTracking, type Press } from "./parts";
import { liteInnerBottomHeight, liteInnerTopHeight, liteOuterBottomHeight, liteOuterTopHeight, LITE_LID_REAR, PARTING_BEVEL, screenSeat } from "./surfaces";

const STYLUS_TRAVEL = 5.2;

/**
 * Procedurally modelled DS Lite–style handheld (original geometry, no extracted assets).
 * Every part is built from simple profiles (extruded rounded rectangles, lathes) in dims.ts units.
 */

const X_AXIS = new THREE.Vector3(1, 0, 0);
const BASE_CENTRE = DEPTH / 2 - R;
const LID_CENTRE = (LID_D + LITE_LID_REAR) / 2;
const LID_DEPTH = LID_D - LITE_LID_REAR;
const D_PAD_X = -5.2;
const D_PAD_Z = 2.62;
const lidFace = (x: number, z: number) => liteInnerTopHeight(x, SCREEN_Z - z);

// Measured from a top-down photo: diamond centred (5.05, 2.56), 0.77 apart.
const ABXY = [["X", 5.05, 1.79], ["Y", 4.28, 2.56], ["A", 5.82, 2.56], ["B", 5.05, 3.33]] as const;
const SMALLS = [["START", 4.1, 5.03], ["SELECT", 4.1, 5.8]] as const;

// Rear edge, between the DS card slot and R (manual, "Wrist Strap Attachment").
export const LITE_STRAP_ATTACHMENT: StrapAttachment = {
  position: [2.75, BASE_TOP - TB * 0.55, -R + 0.016],
  outward: [0, 0, -1],
};

export const LITE_CARTRIDGE_SLOTS: CartridgeSlots = {
  ds: { position: [0, BASE_TOP - TB * 0.46, -R - 0.008], inward: [0, 0, 1], labelNormal: [0, -1, 0], depth: 3.09 },
  gba: { position: [0, BASE_TOP - TB * 0.62, FRONT], inward: [0, 0, -1], labelNormal: [0, -1, 0], depth: 3.65 },
};

// The console ---------------------------------------------------------------

export function DSLite(p: ConsoleModelProps) {
  const held = p.held;
  const tools = usePointerTools();
  const followPointer = usePointerTracking();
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
  // Two-tone Lites (navy, crimson) pair a coloured lid with a black base.
  const baseMat = useMemo(() => {
    if (!p.colors.inner) return shellMat;
    const m = shellMat.clone();
    m.color.set(p.colors.inner);
    return m;
  }, [shellMat, p.colors.inner]);
  useEffect(() => () => { if (baseMat !== shellMat) baseMat.dispose(); }, [baseMat, shellMat]);
  const dark = luminance(p.colors.inner ?? p.colors.shell) < 0.12;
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
  useEffect(() => () => {
    frameMat.dispose();
    holeMat.dispose();
    glassMat.dispose();
    metalMat.dispose();
  }, [frameMat, holeMat, glassMat, metalMat]);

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
    const base = profiledSlab({
      w: W, d: DEPTH, t: TB, rRear: 0.55, rFront: 1.0, bevelBottom: 0.3, bevelTop: PARTING_BEVEL,
      top: (u, v) => liteInnerBottomHeight(u * W / 2, BASE_CENTRE + v * DEPTH / 2),
      bottom: (u, v) => liteOuterBottomHeight(u * W / 2, BASE_CENTRE + v * DEPTH / 2),
    });
    // The lid's slab stops just in front of the hinge barrel, which stays visible (photos).
    const lid = profiledSlab({
      w: W, d: LID_DEPTH, t: TL, rRear: 0.5, rFront: 1.0, bevelBottom: PARTING_BEVEL, bevelTop: 0.27,
      top: (u, v) => liteOuterTopHeight(u * W / 2, LID_CENTRE + v * LID_DEPTH / 2),
      bottom: (u, v) => liteInnerTopHeight(u * W / 2, LID_CENTRE + v * LID_DEPTH / 2),
    });
    const knuckleLen = 1.22;
    const gap = 0.07;
    const barrelLen = W - 2 * (0.08 + knuckleLen + gap);
    const wellOutline = new THREE.ShapeGeometry(crossOutline(1.95, 0.68)).rotateX(-Math.PI / 2);
    const wellGrid = new TessellateModifier(0.23, 10).modify(wellOutline);
    wellOutline.dispose();
    return {
      base,
      lid,
      barrel: barrelGeometry(R - 0.012, barrelLen, 0.05, 0.05),
      barrelLen,
      knuckleL: barrelGeometry(R - 0.002, knuckleLen, 0.32, 0.05),
      knuckleR: barrelGeometry(R - 0.002, knuckleLen, 0.05, 0.32),
      knuckleX: W / 2 - 0.08 - knuckleLen / 2,
      core: new THREE.CylinderGeometry(R - 0.12, R - 0.12, W - 0.6, 20).rotateZ(Math.PI / 2),
      face: buttonGeometry(0.34, 0.3, 0.02, 0.07),
      small: buttonGeometry(0.17, 0.26, 0.015, 0.05),
      rings: ABXY.map(([, x, z]) => conformToFace(new THREE.RingGeometry(0.33, 0.385, 36).rotateX(-Math.PI / 2), liteInnerBottomHeight, x, z)),
      smallRings: SMALLS.map(([, x, z]) => conformToFace(new THREE.RingGeometry(0.165, 0.205, 28).rotateX(-Math.PI / 2), liteInnerBottomHeight, x, z)),
      dpadWell: conformToFace(wellGrid, liteInnerBottomHeight, D_PAD_X, D_PAD_Z),
      shoulder: profiledSlab({ w: 2.25, d: 0.6, t: 0.5, rRear: 0.22, rFront: 0.22, bevelBottom: 0.16, bevelTop: 0.16 }),
      baseHingeSeam: faceDecal(barrelLen, 0.03, liteInnerBottomHeight, 0, R + 0.02),
      lidHingeSeam: faceDecal(barrelLen, 0.03, lidFace, 0, SCREEN_Z - R * 0.95),
      print: faceDecal(1.59, 1.29, liteInnerBottomHeight, 5.1, 5.415),
      speaker: new THREE.CircleGeometry(0.045, 10).rotateX(-Math.PI / 2),
      stylus: barrelGeometry(0.2, 8.75, 0.12, 0.2),
    };
  }, []);
  const bottomSeat = useMemo(() => screenSeat(liteInnerBottomHeight, SCREEN_W + 0.62, SCREEN_H + 0.62, 0.2, 0, SCREEN_Z), []);
  const topSeat = useMemo(() => screenSeat(lidFace, SCREEN_W + 0.62, SCREEN_H + 0.62, 0.2, 0, 0), []);
  useEffect(() => () => {
    for (const geometry of Object.values(geo).flat()) {
      if (geometry instanceof THREE.BufferGeometry) geometry.dispose();
    }
    bottomSeat.geometry.dispose();
    topSeat.geometry.dispose();
  }, [geo, bottomSeat, topSeat]);

  // ---- layout (base top-face frame: y=0 is the base's top surface, z from the hinge) ----
  const BTN_Y = -0.18; // face buttons sit in holes; their tops protrude ~0.12
  const speakerRef = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = speakerRef.current;
    if (!mesh) return;
    const m = new THREE.Matrix4();
    // Speaker grilles: two rows of three holes each side of the top screen.
    let i = 0;
    for (const side of [-1, 1])
      for (const hz of [-0.25, 0.25])
        for (const hx of [-0.5, 0, 0.5]) {
          const x = side * 5.1 + hx;
          mesh.setMatrixAt(i++, m.makeTranslation(x, lidFace(x, hz) + 0.004, hz));
        }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, []);

  // Printed labels next to START / SELECT.
  const printTex = useMemo(
    () =>
      canvasTexture(256, 208, (g) => {
        g.clearRect(0, 0, 256, 208);
        g.font = "600 30px ui-rounded, 'SF Pro Rounded', 'Arial Rounded MT Bold', system-ui, sans-serif";
        g.textAlign = "left";
        g.textBaseline = "middle";
        g.fillStyle = luminance(p.colors.inner ?? p.colors.shell) > 0.4 ? "rgba(40,40,40,0.62)" : "rgba(235,235,235,0.6)";
        g.fillText("START", 16, 42);
        g.fillText("SELECT", 16, 166);
      }),
    [p.colors.shell, p.colors.inner],
  );
  useEffect(() => () => printTex.dispose(), [printTex]);
  const micTex = useMemo(
    () =>
      canvasTexture(128, 52, (g) => {
        g.font = "600 30px ui-rounded, 'SF Pro Rounded', 'Arial Rounded MT Bold', system-ui, sans-serif";
        g.textBaseline = "middle";
        g.fillStyle = luminance(p.colors.shell) > 0.4 ? "rgba(40,40,40,0.62)" : "rgba(235,235,235,0.6)";
        g.fillText("MIC.", 6, 27);
      }),
    [p.colors.shell],
  );
  useEffect(() => () => micTex.dispose(), [micTex]);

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
      (event) => {
        latest.current.onGrab?.(false);
        if (dragging) latest.current.onLidDrag?.(event ? "end" : "cancel", value);
        else if (event && startLid < 0.1) latest.current.onLidToggle(); // a tap on the closed lid opens it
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
  // The power switch is momentary: slide it toward the hinge ("UP") and it
  // springs back. Reaching the top turns the console on; turning it off needs
  // the switch held up for a moment (per the DS Lite manual).
  const sw = useRef({ down: false, dragged: false, target: 0, pos: 0, topSince: -1, fired: false, wasPowered: false });
  const lastPowered = useRef(p.powered);
  if (lastPowered.current !== p.powered) {
    lastPowered.current = p.powered;
    // Animate changes made elsewhere (HUD, keyboard); our own slide already shows.
    if (!sw.current.down) powerKick.current = clock.elapsedTime;
  }
  const POWER_Z = FRONT - 2.05;
  const POWER_TRAVEL = 0.2;
  const HOLD_OFF_S = 0.6;

  const ledMat = useMemo(() => new THREE.MeshBasicMaterial({ color: "#1d2a1f", toneMapped: false }), []);
  const chargeMat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#5a2d10", roughness: 0.25, emissive: "#1a0800" }), []);
  const glowMat = useMemo(
    () => new THREE.SpriteMaterial({ map: glowTexture(), color: "#45ff6a", transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 }),
    [],
  );
  useEffect(() => () => {
    ledMat.dispose();
    chargeMat.dispose();
    glowMat.map?.dispose();
    glowMat.dispose();
  }, [ledMat, chargeMat, glowMat]);
  const ledAngle = THREE.MathUtils.degToRad(28);
  const ledPos = (x: number, out = 0): [number, number, number] => [x, Math.sin(ledAngle) * (R + out), Math.cos(ledAngle) * (R + out)];

  const VOL_Z = FRONT - 2.1;
  const VOL_TRAVEL = 0.62;
  const volKnob = useRef<THREE.Mesh>(null);
  const volShown = useRef(p.volume ?? 0.5);

  const stylus = useRef<THREE.Group>(null);
  const stylusOut = useRef(false);
  const stylusPos = useRef(0);
  const stylusHeld = useRef(false);

  const onStylusDown = (e: ThreeEvent<PointerEvent>) => {
    const slot = stylus.current?.parent;
    if (e.button > 0 || stylusHeld.current || !slot) return;
    // Only the part sticking past the slot can be grabbed.
    const hit = slot.worldToLocal(e.point.clone());
    if (hit.x < 0) return;
    e.stopPropagation();
    stylusHeld.current = true;
    latest.current.onGrab?.(true);

    const world = slot.matrixWorld.clone();
    const start = stylusPos.current;
    const scratch = new THREE.Vector3();
    const pointAt = (value: number) => scratch.copy(hit).addScaledVector(X_AXIS, (value - start) * STYLUS_TRAVEL).applyMatrix4(world);
    let dragged = false;
    const move = (event: PointerEvent) => {
      if (!dragged && Math.hypot(event.clientX - e.clientX, event.clientY - e.clientY) < 5) return;
      dragged = true;
      stylusPos.current = solveParam(tools, tools.ndc(event), pointAt, 0, 1);
    };
    followPointer(e.pointerId, move, (event) => {
      if (event) {
        move(event);
        stylusOut.current = dragged ? stylusPos.current >= 0.5 : !stylusOut.current;
      }
      stylusHeld.current = false;
      latest.current.onGrab?.(false);
    });
  };

  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const t = state.clock.elapsedTime;
    // Power switch: follows the finger while held, springs back on release.
    const s = sw.current;
    const k = t - powerKick.current;
    const kick = k < 0 ? 0 : k < 0.09 ? 1 - (1 - k / 0.09) ** 2 : Math.max(0, 1 - ((k - 0.16) / 0.22) ** 2 * (k > 0.16 ? 1 : 0));
    s.pos = s.down ? approach(s.pos, s.target, 40, dt) : Math.max(kick, approach(s.pos, 0, 22, dt));
    if (s.down && s.pos > 0.9) {
      if (s.topSince < 0) s.topSince = t;
      if (!s.fired && (!s.wasPowered || t - s.topSince >= HOLD_OFF_S)) {
        s.fired = true;
        latest.current.onPower();
      }
    } else s.topSince = -1;
    if (powerKnob.current) powerKnob.current.position.z = POWER_Z - s.pos * POWER_TRAVEL;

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
    if (!stylusHeld.current) stylusPos.current = approach(stylusPos.current, stylusOut.current ? 1 : 0, 9, dt);
    if (stylus.current) stylus.current.position.x = stylusPos.current * STYLUS_TRAVEL;
  });

  const onPowerDown = (e: ThreeEvent<PointerEvent>) => {
    if (e.button > 0 || sw.current.down || !root.current) return;
    e.stopPropagation();
    const s = sw.current;
    Object.assign(s, { down: true, dragged: false, target: 0, topSince: -1, fired: false, wasPowered: latest.current.powered });
    latest.current.onGrab?.(true);
    const rootM = root.current.matrixWorld.clone();
    const pointAt = (v: number) => new THREE.Vector3(W / 2 + 0.06, BASE_TOP - TB / 2, POWER_Z - v * POWER_TRAVEL * 2.5).applyMatrix4(rootM);
    const start = solveParam(tools, tools.ndc(e), pointAt, 0, 1);
    followPointer(e.pointerId, (ev) => {
      if (!s.dragged && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 4) return;
      s.dragged = true;
      s.target = THREE.MathUtils.clamp((solveParam(tools, tools.ndc(ev), pointAt, 0, 1) - start) * 2.5, 0, 1);
    }, (event) => {
      latest.current.onGrab?.(false);
      s.down = false;
      s.target = 0;
      // A plain click flicks the switch: enough to turn the console on, not off.
      if (event && !s.dragged && !s.fired) {
        powerKick.current = clock.elapsedTime;
        if (!s.wasPowered) latest.current.onPower();
      }
    });
  };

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
      <mesh geometry={geo.base} material={baseMat} position={[0, BASE_TOP - TB / 2, BASE_CENTRE]} castShadow receiveShadow />

      {/* top face of the base */}
      <group position={[0, BASE_TOP, 0]}>
        <mesh geometry={bottomSeat.geometry} material={baseMat} position={[0, bottomSeat.supportY, SCREEN_Z]} castShadow receiveShadow />
        <group position={[0, bottomSeat.screenY, SCREEN_Z]}>
          <ScreenAssembly texture={p.bottomTexture} backlight={p.backlight} meshRef={p.bottomScreenRef} frame={frameMat} glass={glassMat} border={0.07} />
        </group>
        {/* seam where the face meets the hinge barrel */}
        <mesh geometry={geo.baseHingeSeam} position={[0, 0.004, R + 0.02]} material={holeMat} raycast={NO_RAYCAST} />

        {/* D-pad sits in a shallow dark well */}
        <mesh geometry={geo.dpadWell} material={holeMat} position={[D_PAD_X, 0.004, D_PAD_Z]} raycast={NO_RAYCAST} />
        <DPad material={buttonMat} held={held} onButton={p.onButton} onGrab={p.onGrab} position={[D_PAD_X, liteInnerBottomHeight(D_PAD_X, D_PAD_Z) - 0.06, D_PAD_Z]} />

        {ABXY.map(([b, x, z], i) => (
          <group key={b}>
            <mesh geometry={geo.rings[i]} material={holeMat} position={[x, 0.004, z]} raycast={NO_RAYCAST} />
            <FaceButton id={b} position={[x, liteInnerBottomHeight(x, z) + BTN_Y, z]} geometry={geo.face} material={letterMats[b]} held={held.has(b)} press={press} />
          </group>
        ))}
        {SMALLS.map(([b, x, z], i) => (
          <group key={b}>
            <mesh geometry={geo.smallRings[i]} material={holeMat} position={[x, 0.004, z]} raycast={NO_RAYCAST} />
            <FaceButton id={b} position={[x, liteInnerBottomHeight(x, z) - 0.18, z]} geometry={geo.small} material={smallBtnMat} held={held.has(b)} press={press} travel={0.06} />
          </group>
        ))}
        <mesh geometry={geo.print} position={[5.1, 0.004, 5.415]} raycast={NO_RAYCAST}>
          <meshBasicMaterial map={printTex} transparent depthWrite={false} toneMapped={false} />
        </mesh>
      </group>

      {/* front edge: Game Pak slot with its dust cover (left of centre), headphone + mic jacks (right) */}
      <group position={[0, BASE_TOP - TB * 0.6, FRONT]}>
        <mesh position={[-0.55, 0, 0.001]} raycast={NO_RAYCAST}>
          <planeGeometry args={[6.1, 0.46]} />
          <meshStandardMaterial color="#121214" roughness={0.7} />
        </mesh>
        <mesh position={[-0.55, 0, 0.012]} raycast={NO_RAYCAST}>
          <boxGeometry args={[5.94, 0.36, 0.02]} />
          <meshStandardMaterial color={dark ? "#2b2b2e" : "#8d8e92"} roughness={0.55} />
        </mesh>
        {[[3.35, 0.13], [3.85, 0.15]].map(([x, r]) => (
          <mesh key={x} position={[x, 0.02, 0.002]} raycast={NO_RAYCAST}>
            <circleGeometry args={[r, 20]} />
            <meshBasicMaterial color="#070707" />
          </mesh>
        ))}
      </group>

      {/* rear edge: AC adapter connector left of the card slot */}
      <mesh position={[-2.75, BASE_TOP - TB * 0.5, -R - 0.001]} rotation={[0, Math.PI, 0]} raycast={NO_RAYCAST}>
        <planeGeometry args={[0.62, 0.28]} />
        <meshBasicMaterial color="#0b0b0c" />
      </mesh>

      {/* right side: power slide switch */}
      <group position={[W / 2, sideY, 0]}>
        <mesh position={[0.004, 0, POWER_Z - 0.1]} rotation={[0, Math.PI / 2, 0]} raycast={NO_RAYCAST}>
          <planeGeometry args={[0.56, 0.24]} />
          <meshBasicMaterial color="#101012" />
        </mesh>
        <mesh
          ref={powerKnob}
          position={[0.035, 0, POWER_Z]}
          material={smallBtnMat}
          castShadow
          userData={{ control: "power" }}
          onPointerDown={onPowerDown}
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
            userData={{ control: "stylus" }}
            onPointerDown={onStylusDown}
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
        <ShoulderButton key={b} id={b} position={[s * (W / 2 - 1.38), BASE_TOP - TB * 0.5, -R - 0.02]} depth={0.6}
          geometry={geo.shoulder} material={trimMat} held={held.has(b)} press={press} />
      ))}

      {/* ================= hinge ================= */}
      <mesh geometry={geo.core} material={holeMat} raycast={NO_RAYCAST} />
      <mesh geometry={geo.knuckleL} material={baseMat} position={[-geo.knuckleX, 0, 0]} castShadow receiveShadow />
      <mesh geometry={geo.knuckleR} material={baseMat} position={[geo.knuckleX, 0, 0]} castShadow receiveShadow />
      {/* power (green) + charge (amber) LEDs on the right hinge knuckle */}
      <mesh position={ledPos(geo.knuckleX - 0.32)} rotation={[-ledAngle, 0, 0]} material={ledMat} scale={[1, 1, 0.45]} raycast={NO_RAYCAST}>
        <sphereGeometry args={[0.065, 14, 8]} />
      </mesh>
      <mesh position={ledPos(geo.knuckleX + 0.02)} rotation={[-ledAngle, 0, 0]} material={chargeMat} scale={[1, 1, 0.45]} raycast={NO_RAYCAST}>
        <sphereGeometry args={[0.065, 14, 8]} />
      </mesh>
      <sprite position={ledPos(geo.knuckleX - 0.32, 0.08)} material={glowMat} scale={[0.42, 0.42, 0.42]} raycast={NO_RAYCAST} />

      {/* ================= lid ================= */}
      <group ref={lidGroup} name="Console lid" userData={{ maxOpenAngle: MAX_OPEN }} onPointerDown={onLidDown}>
        <mesh geometry={geo.lid} material={shellMat} position={[0, 0, LID_CENTRE]} castShadow receiveShadow />
        {/* the lid's rounded rear edge is the central hinge barrel */}
        <mesh geometry={geo.barrel} material={shellMat} castShadow receiveShadow />
        {/* microphone on the barrel's centre, facing the player when open: a slit and "MIC." */}
        <group position={[0, -Math.cos(0.44) * R, Math.sin(0.44) * R]} rotation={[Math.PI - 0.44, 0, 0]}>
          <mesh position={[-0.2, 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]} material={holeMat} raycast={NO_RAYCAST}>
            <planeGeometry args={[0.05, 0.26]} />
          </mesh>
          <mesh position={[0.12, 0.002, 0]} rotation={[-Math.PI / 2, 0, Math.PI]} raycast={NO_RAYCAST}>
            <planeGeometry args={[0.5, 0.2]} />
            <meshBasicMaterial map={micTex} transparent depthWrite={false} toneMapped={false} />
          </mesh>
        </group>
        {/* inner face (faces -Y when closed): flip so +Y points out of the face, +Z toward the hinge */}
        <group position={[0, -R, SCREEN_Z]} rotation={[Math.PI, 0, 0]}>
          {/* the top screen also sits in a raised shell-coloured frame */}
          <mesh geometry={topSeat.geometry} material={shellMat} position={[0, topSeat.supportY, 0]} castShadow receiveShadow />
          <group position={[0, topSeat.screenY, 0]}>
            <ScreenAssembly texture={p.topTexture} backlight={p.backlight} frame={frameMat} glass={glassMat} border={0.07} />
          </group>
          {/* seam where the face meets the hinge barrel */}
          <mesh geometry={geo.lidHingeSeam} position={[0, 0.004, SCREEN_Z - R * 0.95]} material={holeMat} raycast={NO_RAYCAST} />
          <instancedMesh ref={speakerRef} args={[geo.speaker, holeMat, 12]} raycast={NO_RAYCAST} />
          {/* rubber bumpers that meet the base when closed */}
          {[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => (
            <mesh key={`${sx}${sz}`} position={[sx * 5.55, lidFace(sx * 5.55, sz * 2.62) + 0.016, sz * 2.62]} raycast={NO_RAYCAST}>
              <boxGeometry args={[0.24, 0.048, 0.24]} />
              <meshStandardMaterial color={dark ? "#202022" : "#b7b8bb"} roughness={0.9} />
            </mesh>
          ))}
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
