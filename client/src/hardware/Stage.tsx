import { ContactShadows, Environment, Lightformer, OrbitControls } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef, useSyncExternalStore } from "react";
import * as THREE from "three";
import { system } from "../os/System";
import { attachTouchBridge } from "../input/touchBridge";
import { pollGamepads } from "../input/keyboard";
import { useStore } from "../store/profile";
import { DSLite } from "./DSLite";
import { SHELLS } from "./palettes";

export type CameraMode = "play" | "inspect";

export const PLAY_POS = new THREE.Vector3(0, 19.5, 17.5);
export const PLAY_TARGET = new THREE.Vector3(0, 1.6, 0.2);

export function useSystemSnapshot() {
  return useSyncExternalStore(
    (cb) => system.subscribe(cb),
    () => `${system.power}|${system.lidOpen}|${[...system.heldButtons].join(",")}`,
  );
}

/** The 3D scene: console, lighting, camera rig and the screen-input bridge. */
export function Stage({ mode, lidOpen, onLidToggle }: { mode: CameraMode; lidOpen: boolean; onLidToggle(): void }) {
  useSystemSnapshot();
  const hw = useStore((s) => s.hardware);
  const shell = SHELLS[hw.shell] ?? SHELLS["polar-white"];
  const bottomRef = useRef<THREE.Mesh>(null);
  const controls = useRef<any>(null);
  const { gl, camera, scene } = useThree();
  if (import.meta.env.DEV) (window as any).__scene = { scene, camera, gl };
  const lid = useRef(lidOpen ? 1 : 0);
  const lidVel = useRef(0);
  const backlight = useRef(0);
  const transition = useRef(1);

  useEffect(() => {
    transition.current = 0;
  }, [mode]);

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

    // Slightly under-damped spring: the hinge settles with a tiny, physical overshoot.
    const k = 70;
    const c = 2 * Math.sqrt(k) * 0.82;
    const target = lidOpen ? 1 : 0;
    lidVel.current += (k * (target - lid.current) - c * lidVel.current) * dt;
    lid.current = THREE.MathUtils.clamp(lid.current + lidVel.current * dt, 0, 1.015);
    system.setLid(lid.current > 0.35);

    const light = system.awake ? 1 : 0;
    backlight.current += (light - backlight.current) * Math.min(1, dt * (light ? 10 : 6));

    if (mode === "play" && transition.current < 1) {
      transition.current = Math.min(1, transition.current + dt * 1.6);
      const a = 1 - Math.pow(1 - transition.current, 3);
      camera.position.lerp(PLAY_POS, a);
      controls.current?.target.lerp(PLAY_TARGET, a);
      controls.current?.update();
    }
  });

  return (
    <>
      <color attach="background" args={["#d9d6cf"]} />
      <ambientLight intensity={0.35} />
      <directionalLight position={[6, 14, 8]} intensity={1.6} castShadow shadow-mapSize={[1024, 1024]} />
      <directionalLight position={[-8, 6, -4]} intensity={0.4} />
      {/* Procedural studio environment: soft overhead box + window strips. No network fetch. */}
      <Environment resolution={256} environmentIntensity={0.6}>
        <Lightformer form="rect" intensity={2.2} position={[0, 12, 2]} rotation-x={Math.PI / 2} scale={[18, 10, 1]} />
        <Lightformer form="rect" intensity={1.2} position={[-12, 4, 4]} rotation-y={Math.PI / 2} scale={[10, 4, 1]} color="#fff4e6" />
        <Lightformer form="rect" intensity={0.8} position={[12, 3, -2]} rotation-y={-Math.PI / 2} scale={[8, 3, 1]} color="#e6f0ff" />
        <Lightformer form="ring" intensity={0.6} position={[0, 4, 14]} scale={6} />
      </Environment>
      <DSLite
        topTexture={system.screens.top.texture}
        bottomTexture={system.screens.bottom.texture}
        lid={lid}
        powered={system.power !== "off"}
        backlight={backlight}
        bottomScreenRef={bottomRef}
        held={system.heldButtons}
        onButton={(b, d) => system.button(b, d)}
        onPower={() => system.togglePower()}
        onLidToggle={onLidToggle}
        colors={{ shell: shell.shell, buttons: shell.buttons }}
      />
      <ContactShadows position={[0, -1.06, 1]} opacity={0.35} scale={30} blur={2.4} far={6} />
      <OrbitControls
        ref={controls}
        makeDefault
        enabled={mode === "inspect"}
        enablePan={false}
        minDistance={9}
        maxDistance={40}
        target={PLAY_TARGET}
      />
    </>
  );
}
