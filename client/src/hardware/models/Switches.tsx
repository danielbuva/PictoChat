import { useModelFrame } from "./modelActivity";
import { type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { canvasTexture, profiledSlab } from "../geometry";
import type { ConsoleModelProps } from "../types";
import { approach, buttonTravel, NO_RAYCAST, solveParam, usePointerTools, usePointerTracking } from "./parts";

type Controls = Pick<ConsoleModelProps, "powered" | "onPower" | "onReset" | "onGrab" | "onControl" | "volume" | "onVolume" | "onVolumeStep">;
type Point = [number, number, number];
const HOLD_TO_POWER_OFF_MS = 1000;

/**
 * The rectangular power button toggles the console. The round power/reset
 * button uses a tap for the menu and a hold for shutdown.
 */
export function FacePower({ position, kind, material, controls, engravedCap }: {
  position: Point;
  kind: "wide" | "round";
  material: THREE.Material;
  controls: Controls;
  engravedCap?: THREE.BufferGeometry;
}) {
  const slide = kind === "wide";
  const cap = useRef<THREE.Group>(null);
  const down = useRef(false);
  const travel = useRef({ x: 0, v: 0 });
  const latest = useRef(controls);
  latest.current = controls;
  const follow = usePointerTracking();
  const legend = useMemo(() => engravedCap ? null : slide ? canvasTexture(128, 40, (g) => {
    // The original's button carries the word itself.
    g.fillStyle = "#b9b8bb";
    g.font = "bold 24px Arial, Helvetica, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("POWER", 64, 21);
  }) : canvasTexture(64, 64, (g) => {
    g.strokeStyle = "#cac9cb";
    g.lineWidth = 5;
    g.lineCap = "round";
    g.beginPath();
    g.arc(32, 34, 15, -Math.PI * 0.28, Math.PI * 1.28);
    g.stroke();
    g.beginPath();
    g.moveTo(32, 15);
    g.lineTo(32, 32);
    g.stroke();
  }), [engravedCap, slide]);
  useEffect(() => () => legend?.dispose(), [legend]);

  useModelFrame((_, dt) => {
    if (cap.current) cap.current.position.y = -0.06 * buttonTravel(travel.current, Number(down.current), dt);
  });

  const press = (e: ThreeEvent<PointerEvent>) => {
    if (e.button > 0 || down.current) return;
    e.stopPropagation();
    down.current = true;
    latest.current.onGrab?.(true);
    latest.current.onControl?.("power-button", true);
    const wasPowered = latest.current.powered;
    let held = false;
    const timer = !slide && wasPowered ? window.setTimeout(() => {
      held = true;
      if (latest.current.powered) latest.current.onPower();
    }, HOLD_TO_POWER_OFF_MS) : undefined;
    follow(e.pointerId, () => {}, (event) => {
      window.clearTimeout(timer);
      down.current = false;
      latest.current.onGrab?.(false);
      latest.current.onControl?.("power-button", false);
      if (!event || held) return;
      if (wasPowered !== latest.current.powered) return;
      if (!wasPowered || slide) latest.current.onPower();
      else latest.current.onReset?.();
    });
  };

  return (
    <group position={position}>
      {!engravedCap && (
        <mesh position={[0, 0.005, 0]} raycast={NO_RAYCAST}>
          {slide ? <boxGeometry args={[1.1, 0.022, 0.4]} /> : <cylinderGeometry args={[0.3, 0.3, 0.022, 32]} />}
          <meshBasicMaterial color="#141417" />
        </mesh>
      )}
      <group ref={cap}>
        <mesh geometry={engravedCap} position={[0, engravedCap ? 0 : 0.044, 0]} material={material} onPointerDown={press} userData={{ control: "power" }}>
          {!engravedCap && (slide ? <boxGeometry args={[0.98, 0.088, 0.30]} /> : <cylinderGeometry args={[0.24, 0.25, 0.088, 32]} />)}
        </mesh>
        {legend && (
          <mesh position={[0, 0.089, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NO_RAYCAST}>
            <planeGeometry args={slide ? [0.8, 0.25] : [0.30, 0.30]} />
            <meshBasicMaterial map={legend} toneMapped={false} transparent depthWrite={false} />
          </mesh>
        )}
      </group>
    </group>
  );
}

/** The original DS slider travels left to right on the front edge. */
export function FrontVolumeSlider({ position, material, controls }: {
  position: Point;
  material: THREE.Material;
  controls: Controls;
}) {
  const root = useRef<THREE.Group>(null);
  const knob = useRef<THREE.Mesh>(null);
  const latest = useRef(controls);
  latest.current = controls;
  const tools = usePointerTools();
  const follow = usePointerTracking();
  const travel = 0.8;

  useModelFrame((_, dt) => {
    if (knob.current) {
      knob.current.position.x = approach(knob.current.position.x, ((controls.volume ?? 0.5) - 0.5) * travel, 32, dt);
    }
  });

  const press = (e: ThreeEvent<PointerEvent>) => {
    if (!root.current || e.button > 0) return;
    e.stopPropagation();
    latest.current.onGrab?.(true);
    latest.current.onControl?.("volume-slider", true);
    const world = root.current.matrixWorld.clone();
    const pointAt = (v: number) => new THREE.Vector3((v - 0.5) * travel, 0, 0.07).applyMatrix4(world);
    const update = (event: { clientX: number; clientY: number }) => {
      latest.current.onVolume?.(solveParam(tools, tools.ndc(event), pointAt, 0, 1));
    };
    update(e);
    follow(e.pointerId, update, () => {
      latest.current.onControl?.("volume-slider", false);
      latest.current.onGrab?.(false);
    });
  };

  return (
    <group ref={root} position={position}>
      <mesh onPointerDown={press}>
        <boxGeometry args={[travel + 0.34, 0.25, 0.025]} />
        <meshBasicMaterial color="#202023" />
      </mesh>
      <mesh ref={knob} position={[(controls.volume ?? 0.5) * travel - travel / 2, 0, 0.055]}
        material={material} onPointerDown={press} userData={{ control: "volume-slider" }}>
        <boxGeometry args={[0.29, 0.18, 0.11]} />
      </mesh>
    </group>
  );
}

export function SideVolumeButtons({ position, material, controls, lowProfile = false, projection = 0, spacing }: {
  position: Point;
  material: THREE.Material;
  controls: Controls;
  lowProfile?: boolean;
  spacing?: number;
  projection?: number;
}) {
  const recess = useMemo(() => lowProfile ? profiledSlab({ w: 0.29, d: 1.54, t: 0.025,
    rRear: 0.075, rFront: 0.075, bevelBottom: 0.004, bevelTop: 0.012 }).rotateZ(Math.PI / 2) : null, [lowProfile]);
  useEffect(() => () => recess?.dispose(), [recess]);
  return (
    <group position={position}>
      <mesh geometry={recess ?? undefined} raycast={NO_RAYCAST}>
        {!recess && <boxGeometry args={[0.035, 0.37, 1.74]} />}
        <meshBasicMaterial color="#141417" />
      </mesh>
      <VolumeButton direction={1} material={material} controls={controls} lowProfile={lowProfile} projection={projection} spacing={spacing} />
      <VolumeButton direction={-1} material={material} controls={controls} lowProfile={lowProfile} projection={projection} spacing={spacing} />
    </group>
  );
}

function VolumeButton({ direction, material, controls, lowProfile = false, projection = 0, spacing = lowProfile ? 0.75 : 0.82 }: {
  direction: 1 | -1;
  material: THREE.Material;
  controls: Controls;
  lowProfile?: boolean;
  spacing?: number;
  projection?: number;
}) {
  const button = useRef<THREE.Group>(null);
  const down = useRef(false);
  const latest = useRef(controls);
  latest.current = controls;
  const follow = usePointerTracking();
  const capGeometry = useMemo(() => lowProfile ? profiledSlab({ w: 0.25, d: 0.735, t: 0.065 + projection,
    rRear: 0.058, rFront: 0.058, bevelBottom: 0.01, bevelTop: 0.025 }).rotateZ(Math.PI / 2) : null, [lowProfile, projection]);
  useEffect(() => () => capGeometry?.dispose(), [capGeometry]);
  const x = lowProfile ? -0.015 - projection / 2 : -0.06;
  const markX = lowProfile ? -0.033 - projection / 2 : -0.067;
  const control = direction > 0 ? "volume-up" : "volume-down";
  useModelFrame((_, dt) => {
    if (button.current) button.current.position.x = approach(button.current.position.x, down.current ? x + (lowProfile ? 0.025 : 0.05) : x, 36, dt);
  });

  const press = (e: ThreeEvent<PointerEvent>) => {
    if (e.button > 0 || down.current) return;
    e.stopPropagation();
    down.current = true;
    latest.current.onGrab?.(true);
    latest.current.onControl?.(control, true);
    const step = () => latest.current.onVolumeStep?.(direction / 16);
    step();
    let repeat: number | undefined;
    const hold = window.setTimeout(() => {
      step();
      repeat = window.setInterval(step, 85);
    }, 320);
    follow(e.pointerId, () => {}, () => {
      window.clearTimeout(hold);
      window.clearInterval(repeat);
      down.current = false;
      latest.current.onControl?.(control, false);
      latest.current.onGrab?.(false);
    });
  };

  return (
    <group ref={button} position={[x, 0, -direction * spacing / 2]}>
      <mesh geometry={capGeometry ?? undefined} material={material} onPointerDown={press} userData={{ control }}>
        {!capGeometry && <boxGeometry args={[0.13, 0.25, 0.76]} />}
      </mesh>
      <mesh position={[markX, 0, 0]} raycast={NO_RAYCAST}>
        <boxGeometry args={[0.015, 0.027, 0.16]} />
        <meshStandardMaterial color="#b1adb4" roughness={0.8} />
      </mesh>
      {direction > 0 && (
        <mesh position={[markX, 0, 0]} raycast={NO_RAYCAST}>
          <boxGeometry args={[0.015, 0.15, 0.027]} />
          <meshStandardMaterial color="#b1adb4" roughness={0.8} />
        </mesh>
      )}
    </group>
  );
}
