import { RoundedBox } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import type { Button } from "../os/types";
import type { ConsoleModelProps } from "./types";

// Approximate DS Lite proportions (cm). Closed: 13.3 × 7.39 × 2.15.
const W = 13.3;
const D = 7.39;
const HALF_T = 1.05;
const SCREEN_W = 6.15;
const SCREEN_H = SCREEN_W * (192 / 256);
const MAX_OPEN = THREE.MathUtils.degToRad(155);

function ScreenMesh({ texture, backlight, meshRef }: { texture: THREE.Texture; backlight: React.RefObject<number>; meshRef?: React.Ref<THREE.Mesh> }) {
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ map: texture, toneMapped: false }), [texture]);
  useFrame(() => {
    const c = 0.03 + 0.97 * backlight.current;
    mat.color.setRGB(c, c, c);
  });
  return (
    <mesh ref={meshRef} material={mat} rotation={[-Math.PI / 2, 0, 0]}>
      <planeGeometry args={[SCREEN_W, SCREEN_H]} />
    </mesh>
  );
}

function PushButton({
  id,
  position,
  radius = 0.42,
  color,
  held,
  onButton,
  label,
}: {
  id: Button;
  position: [number, number, number];
  radius?: number;
  color: string;
  held: boolean;
  onButton(b: Button, down: boolean): void;
  label?: string;
}) {
  return (
    <mesh
      position={[position[0], position[1] + (held ? 0.02 : 0.1), position[2]]}
      onPointerDown={(e) => {
        e.stopPropagation();
        (e.target as Element)?.setPointerCapture?.(e.pointerId);
        onButton(id, true);
      }}
      onPointerUp={(e) => {
        e.stopPropagation();
        onButton(id, false);
      }}
      onPointerCancel={() => onButton(id, false)}
      userData={{ button: id, label }}
    >
      <cylinderGeometry args={[radius, radius, 0.22, 32]} />
      <meshStandardMaterial color={color} roughness={0.35} metalness={0} />
    </mesh>
  );
}

function DPad({ color, held, onButton, position }: { color: string; held: ReadonlySet<Button>; onButton(b: Button, d: boolean): void; position: [number, number, number] }) {
  const tilt = 0.06;
  const rx = (held.has("DOWN") ? tilt : 0) - (held.has("UP") ? tilt : 0);
  const rz = (held.has("LEFT") ? tilt : 0) - (held.has("RIGHT") ? tilt : 0);
  const arm = 0.55;
  const dirs: [Button, number, number][] = [
    ["UP", 0, -arm],
    ["DOWN", 0, arm],
    ["LEFT", -arm, 0],
    ["RIGHT", arm, 0],
  ];
  return (
    <group position={position} rotation={[rx, 0, rz]}>
      <RoundedBox args={[1.75, 0.2, 0.58]} radius={0.06} position={[0, 0.1, 0]}>
        <meshStandardMaterial color={color} roughness={0.4} />
      </RoundedBox>
      <RoundedBox args={[0.58, 0.2, 1.75]} radius={0.06} position={[0, 0.1, 0]}>
        <meshStandardMaterial color={color} roughness={0.4} />
      </RoundedBox>
      {dirs.map(([b, x, z]) => (
        <mesh
          key={b}
          position={[x, 0.22, z]}
          visible={false}
          onPointerDown={(e) => {
            e.stopPropagation();
            onButton(b, true);
          }}
          onPointerUp={(e) => {
            e.stopPropagation();
            onButton(b, false);
          }}
          onPointerLeave={() => held.has(b) && onButton(b, false)}
        >
          <boxGeometry args={[0.6, 0.1, 0.6]} />
        </mesh>
      ))}
    </group>
  );
}

/**
 * Procedurally modelled DS Lite–style handheld (original geometry, no extracted assets).
 */
export function DSLite(p: ConsoleModelProps) {
  const shellMat = useMemo(
    () => new THREE.MeshPhysicalMaterial({ color: p.colors.shell, roughness: 0.18, clearcoat: 0.8, clearcoatRoughness: 0.12 }),
    [p.colors.shell],
  );
  const bezelMat = useMemo(() => new THREE.MeshStandardMaterial({ color: "#1a1a1c", roughness: 0.5 }), []);
  const held = p.held;
  const lidGroup = useRef<THREE.Group>(null);
  useFrame(() => {
    if (lidGroup.current) lidGroup.current.rotation.x = -p.lid.current * MAX_OPEN;
  });

  return (
    <group>
      {/* ---------------- base ---------------- */}
      <group position={[0, -HALF_T / 2, D / 2]}>
        <RoundedBox args={[W, HALF_T, D]} radius={0.45} smoothness={6} material={shellMat} castShadow receiveShadow />
        {/* touch screen bezel + screen */}
        <mesh position={[0, HALF_T / 2 + 0.001, -0.05]} rotation={[-Math.PI / 2, 0, 0]} material={bezelMat}>
          <planeGeometry args={[SCREEN_W + 0.35, SCREEN_H + 0.35]} />
        </mesh>
        <group position={[0, HALF_T / 2 + 0.004, -0.05]}>
          <ScreenMesh texture={p.bottomTexture} backlight={p.backlight} meshRef={p.bottomScreenRef} />
        </group>
        <DPad color="#2a2a2a" held={held} onButton={p.onButton} position={[-4.95, HALF_T / 2, -0.35]} />
        {(
          [
            ["X", 4.95, -1.05],
            ["Y", 4.25, -0.35],
            ["A", 5.65, -0.35],
            ["B", 4.95, 0.35],
          ] as [Button, number, number][]
        ).map(([b, x, z]) => (
          <PushButton key={b} id={b} position={[x, HALF_T / 2 - 0.08, z]} radius={0.3} color={p.colors.buttons} held={held.has(b)} onButton={p.onButton} />
        ))}
        <PushButton id="START" position={[4.6, HALF_T / 2 - 0.1, 1.75]} radius={0.17} color="#cfcfcf" held={held.has("START")} onButton={p.onButton} />
        <PushButton id="SELECT" position={[4.6, HALF_T / 2 - 0.1, 2.35]} radius={0.17} color="#cfcfcf" held={held.has("SELECT")} onButton={p.onButton} />
        {/* power + charge LEDs */}
        <mesh position={[-5.6, HALF_T / 2 + 0.002, 2.9]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[0.07, 16]} />
          <meshBasicMaterial color={p.powered ? "#46ff6a" : "#2a3a2c"} toneMapped={false} />
        </mesh>
        {/* power slide switch on the right side */}
        <mesh
          position={[W / 2 + 0.02, 0, 0.6]}
          onPointerDown={(e) => {
            e.stopPropagation();
            p.onPower();
          }}
        >
          <boxGeometry args={[0.12, 0.35, 0.7]} />
          <meshStandardMaterial color="#9a9a9a" roughness={0.3} metalness={0.4} />
        </mesh>
        {/* shoulders */}
        {(
          [
            ["L", -W / 2 + 1.2],
            ["R", W / 2 - 1.2],
          ] as [Button, number][]
        ).map(([b, x]) => (
          <mesh
            key={b}
            position={[x, held.has(b) ? -0.04 : 0, -D / 2 - 0.08]}
            onPointerDown={(e) => {
              e.stopPropagation();
              p.onButton(b, true);
            }}
            onPointerUp={(e) => {
              e.stopPropagation();
              p.onButton(b, false);
            }}
          >
            <boxGeometry args={[2.2, 0.45, 0.25]} />
            <meshStandardMaterial color="#c8c8c8" roughness={0.3} />
          </mesh>
        ))}
      </group>

      {/* ---------------- hinge ---------------- */}
      <mesh rotation={[0, 0, Math.PI / 2]} position={[0, 0, 0]}>
        <cylinderGeometry args={[0.32, 0.32, W - 3.2, 32]} />
        <meshStandardMaterial color="#d0d0d0" roughness={0.25} metalness={0.2} />
      </mesh>

      {/* ---------------- lid ---------------- */}
      <group>
        <group ref={lidGroup}>
          {/* Lid lies on top of the base when closed (angle 0) and swings up about X. */}
          <group position={[0, HALF_T / 2, D / 2]}>
            <RoundedBox
              args={[W, HALF_T, D]}
              radius={0.45}
              smoothness={6}
              material={shellMat}
              castShadow
              onPointerDown={(e) => {
                if (p.lid.current < 0.1) {
                  e.stopPropagation();
                  p.onLidToggle();
                }
              }}
            />
            <group rotation={[Math.PI, 0, 0]} position={[0, -HALF_T / 2 - 0.001, 0]}>
              <mesh rotation={[-Math.PI / 2, 0, 0]} material={bezelMat}>
                <planeGeometry args={[SCREEN_W + 0.35, SCREEN_H + 0.35]} />
              </mesh>
              <group position={[0, 0.003, 0]}>
                <ScreenMesh texture={p.topTexture} backlight={p.backlight} />
              </group>
              {[-1, 1].map((s) => (
                <group key={s} position={[s * 4.9, 0.002, 0]}>
                  {Array.from({ length: 4 }, (_, i) => (
                    <mesh key={i} position={[0, 0, (i - 1.5) * 0.28]} rotation={[-Math.PI / 2, 0, 0]}>
                      <circleGeometry args={[0.06, 12]} />
                      <meshBasicMaterial color="#555" />
                    </mesh>
                  ))}
                </group>
              ))}
            </group>
          </group>
        </group>
      </group>
    </group>
  );
}
