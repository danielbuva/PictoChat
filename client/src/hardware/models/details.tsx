import { useModelFrame } from "./modelActivity";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { canvasTexture, conformToFace, faceDecal, roundedRectShape, type FaceHeight } from "../geometry";
import { NO_RAYCAST } from "./parts";

type Point = [number, number, number];

export function FacePrint({ text, color, position, width, height = 0.26, weight = 600, surface }: {
  text: string;
  color: string;
  position: Point;
  width: number;
  height?: number;
  weight?: number;
  surface: FaceHeight;
}) {
  const texture = useMemo(() => canvasTexture(256, 64, (g) => {
    g.fillStyle = color;
    g.font = `${weight} 40px system-ui`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(text, 128, 32, 250);
  }), [text, color, weight]);
  useEffect(() => () => texture.dispose(), [texture]);
  const [x, , z] = position;
  const geometry = useMemo(() => faceDecal(width, height, surface, x, z), [width, height, surface, x, z]);
  useEffect(() => () => geometry.dispose(), [geometry]);

  return (
    <mesh position={position} geometry={geometry} raycast={NO_RAYCAST}>
      <meshBasicMaterial map={texture} depthWrite={false} transparent toneMapped={false} />
    </mesh>
  );
}

/** The original uses perforated 6×4 grids, the DSi family uses small horizontal outlets. */
export function Speakers({ x, z, perforated, surface }: { x: number; z: number; perforated: boolean; surface: FaceHeight }) {
  const holes = useMemo(() => {
    if (!perforated) return [-1, 1].map((side) => [side * x, z]);
    const out: number[][] = [];
    for (const side of [-1, 1]) {
      for (let row = 0; row < 4; row++) {
        for (let column = 0; column < 6; column++) {
          out.push([side * x + (column - 2.5) * 0.44, z + (row - 1.5) * 0.44]);
        }
      }
    }
    return out;
  }, [perforated, x, z]);
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const matrix = new THREE.Matrix4().makeRotationX(-Math.PI / 2);
    holes.forEach(([x, z], i) => mesh.setMatrixAt(i, matrix.setPosition(x, surface(x, z), z)));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [holes, surface]);

  return (
    <group position={[0, 0.006, 0]}>
      <instancedMesh ref={ref} args={[undefined, undefined, holes.length]} raycast={NO_RAYCAST}>
        {perforated ? <circleGeometry args={[0.048, 12]} /> : <planeGeometry args={[0.38, 0.105]} />}
        <meshBasicMaterial color="#101014" />
      </instancedMesh>
    </group>
  );
}

export function Lens({ position, rotation = [0, 0, 0], radius, outer = false, flush = false }: {
  position: Point;
  rotation?: Point;
  radius: number;
  outer?: boolean;
  /** Set into the shell, level with its surface (the DSi's outer camera). */
  flush?: boolean;
}) {
  if (flush) {
    return (
      <group position={position} rotation={rotation}>
        <mesh position={[0, 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NO_RAYCAST}>
          <circleGeometry args={[radius, 40]} />
          <meshPhysicalMaterial color="#141418" roughness={0.12} clearcoat={1} clearcoatRoughness={0.05} />
        </mesh>
        <mesh position={[0, 0.003, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NO_RAYCAST}>
          <ringGeometry args={[radius * 0.3, radius * 0.42, 32]} />
          <meshStandardMaterial color="#3a3b44" roughness={0.3} metalness={0.5} />
        </mesh>
        <mesh position={[0, 0.0035, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NO_RAYCAST}>
          <circleGeometry args={[radius * 0.3, 24]} />
          <meshPhysicalMaterial color="#0d0f1c" roughness={0.08} clearcoat={1} metalness={0.4} />
        </mesh>
        {outer && (
          <mesh position={[radius * 2.2, 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={NO_RAYCAST}>
            <circleGeometry args={[0.05, 16]} />
            <meshStandardMaterial color="#5d3031" roughness={0.35} />
          </mesh>
        )}
      </group>
    );
  }
  return (
    <group position={position} rotation={rotation}>
      <mesh raycast={NO_RAYCAST}>
        <cylinderGeometry args={[radius, radius * 1.07, 0.035, 32]} />
        <meshStandardMaterial color="#27272c" roughness={0.55} />
      </mesh>
      <mesh position={[0, 0.024, 0]} scale={[1, 0.32, 1]} raycast={NO_RAYCAST}>
        <sphereGeometry args={[radius * 0.71, 24, 10]} />
        <meshPhysicalMaterial color="#111423" roughness={0.13} clearcoat={0.85} metalness={0.38} />
      </mesh>
      <mesh position={[-radius * 0.16, 0.025 + radius * 0.23, radius * 0.14]} rotation={[-Math.PI / 2, 0, 0]} raycast={NO_RAYCAST}>
        <circleGeometry args={[radius * 0.19, 16]} />
        <meshBasicMaterial color="#444660" />
      </mesh>
      {outer && (
        <mesh position={[0, 0.004, radius * 1.95]} rotation={[-Math.PI / 2, 0, 0]} raycast={NO_RAYCAST}>
          <circleGeometry args={[0.065, 16]} />
          <meshStandardMaterial color="#5d3031" roughness={0.35} />
        </mesh>
      )}
    </group>
  );
}

export function Indicators({ position, original, powered, asleep, wireless, brightness = 1, surface, recessedSpacing, barrelRadius, barrelSurface, barrelSpacing = 0.30, barrelScale = 1, barrelWidthScale = 1, barrelLensInset = -0.004, barrelLensSegments = 28, diffusedLens = false }: {
  position: Point;
  original: boolean;
  powered: boolean;
  asleep?: boolean;
  wireless?: boolean;
  brightness?: number;
  surface?: FaceHeight;
  recessedSpacing?: number;
  barrelRadius?: number;
  barrelSurface?: FaceHeight;
  barrelSpacing?: number;
  barrelScale?: number;
  barrelWidthScale?: number;
  barrelLensInset?: number;
  barrelLensSegments?: number;
  diffusedLens?: boolean;
}) {
  const led = useRef<THREE.MeshBasicMaterial>(null);
  const wirelessLight = useMemo(() => new THREE.Color("#554b28").lerp(new THREE.Color("#eabc4f"), brightness), [brightness]);
  const powerLens = useRef<THREE.MeshStandardMaterial>(null);
  const live = useMemo(() => new THREE.Color(original ? "#75ef63" : "#5eabff"), [original]);
  const dark = useMemo(() => new THREE.Color(original ? "#344333" : "#23344b"), [original]);
  useModelFrame(({ clock }) => {
    const strength = powered ? (asleep ? 0.5 - 0.5 * Math.cos(clock.elapsedTime * Math.PI) : 1) : 0;
    led.current?.color.copy(dark).lerp(live, strength * brightness);
    if (powerLens.current) powerLens.current.emissiveIntensity = 0.86 * strength * brightness;
  });

  const indicators = recessedSpacing ? ["charge", "power"] : original ? ["power", "charge"] : ["wireless", "charge", "power"];
  const spacing = recessedSpacing ?? (original ? 0.3 : 0.2);
  const [x, , z] = position;
  const recessedLenses = useMemo(() => {
    if (!recessedSpacing || !surface) return [];
    return [x, x + recessedSpacing].map((lensX) => {
      const lens = new THREE.ShapeGeometry(roundedRectShape(0.085, 0.216, 0.026), 8).rotateX(-Math.PI / 2);
      return conformToFace(lens, (sampleX, sampleZ) => surface(sampleX, sampleZ) - surface(lensX, z), lensX, z);
    });
  }, [recessedSpacing, surface, x, z]);
  const barrelWindow = useMemo(() => {
    if (!barrelRadius) return null;
    const halfWidth = 0.048 * barrelScale * barrelWidthScale, halfLength = 0.15 * barrelScale;
    const lens = new THREE.PlaneGeometry(2, halfLength * 2, diffusedLens ? 6 : 1, barrelLensSegments).rotateX(-Math.PI / 2);
    const points = lens.attributes.position;
    for (let i = 0; i < points.count; i++) {
      const dz = points.getZ(i);
      const tip = Math.max(0, Math.abs(dz) - (halfLength - halfWidth));
      const x = points.getX(i) * Math.sqrt(Math.max(0, halfWidth ** 2 - tip ** 2));
      points.setX(i, x);
      if (diffusedLens) points.setY(i, 0.006 * (1 - (x * x + tip * tip) / halfWidth ** 2));
    }
    return conformToFace(lens, (x, dz) => (barrelSurface?.(x, z + dz) ?? Math.sqrt(barrelRadius ** 2 - (z + dz) ** 2)) - barrelLensInset);
  }, [barrelRadius, barrelSurface, barrelScale, barrelWidthScale, barrelLensInset, barrelLensSegments, diffusedLens, z]);
  useEffect(() => () => barrelWindow?.dispose(), [barrelWindow]);
  useEffect(() => () => recessedLenses.forEach((lens) => lens.dispose()), [recessedLenses]);
  return (
    // Original: two slits in the face's front strip. DSi family: a row on the hinge end.
    <group position={position} rotation={[original || barrelWindow ? 0 : Math.PI / 2 - 0.45, 0, 0]}>
      {indicators.map((id, i) => (
        <group key={id} position={[i * (barrelWindow ? barrelSpacing : spacing), surface?.(position[0] + i * (recessedSpacing ?? 0.3), position[2]) ?? 0, 0]}>
          {!recessedSpacing && !barrelWindow && (
            <mesh raycast={NO_RAYCAST}>
              <boxGeometry args={original ? [0.11, 0.02, 0.27] : [0.1, 0.02, 0.3]} />
              <meshStandardMaterial color="#161619" roughness={0.72} />
            </mesh>
          )}
          <mesh position={[0, recessedLenses[i] || barrelWindow ? 0 : 0.011, 0]} geometry={barrelWindow ?? recessedLenses[i]} raycast={NO_RAYCAST}>
            {!barrelWindow && !recessedLenses[i] && <boxGeometry args={original ? [0.06, 0.006, 0.2] : [0.055, 0.006, 0.24]} />}
            {diffusedLens ? (
              <meshStandardMaterial ref={id === "power" ? powerLens : undefined}
                color={id === "power" ? "#142137" : id === "charge" ? "#39241a" : "#37301e"}
                emissive={id === "power" ? live : "#eabc4f"}
                emissiveIntensity={Number(powered && (id === "power" || (id === "wireless" && wireless))) * 0.86 * brightness}
                roughness={0.42} envMapIntensity={0.24} toneMapped={false} />
            ) : id === "power" ? (
              <meshBasicMaterial ref={led} toneMapped={false} color={recessedSpacing || barrelWindow ? (powered && !asleep ? live : dark) : undefined} />
            ) : (
              <meshBasicMaterial color={id === "charge" ? "#64402d" : (powered && wireless ? wirelessLight : "#554b28")} toneMapped={false} />
            )}
          </mesh>
        </group>
      ))}
    </group>
  );
}
