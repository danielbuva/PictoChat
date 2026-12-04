import { useGraphics } from "../../graphics/store";
import { useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";
import type { Hardware } from "../../store/profile";
import { BASE_TOP, DEPTH, FRONT, MAX_OPEN, R, TB, W } from "../dims";
import type { ClamshellDimensions } from "../models/dimensions";
import type { StrapAttachment } from "../types";
import { CHARM_HALF_THICKNESS, CHARM_RADIUS, EYELET_Y, createCharm } from "./charms";
import { LoopGeometry } from "./LoopGeometry";
import { Cord, RoundedShell } from "./physics";
import { ShellStickers } from "./Stickers";

const NO_RAYCAST = () => null;
const UP = new THREE.Vector3(0, 1, 0);
const CHAIN_LINKS = 8;
const STRAP_LINKS = 11;
const CORD_RADIUS = 0.033;
const CORD_COLLISION_RADIUS = 0.064;
const CORD_START = 0.24;
const SHELL_MOTION_TOLERANCE = 1e-5;
const CORD_COLORS = ["#dbc389", "#bb93c2", "#d98b96"];
const CHAIN_LENGTHS = [0.29, 0.236, 0.195];
const CHAIN_ANGLES = [-0.65, 0, 0.76];

interface Props {
  consoleRef: RefObject<THREE.Group | null>;
  attachment: StrapAttachment;
  hardware: Hardware;
  dims?: ClamshellDimensions;
  lid: RefObject<number>;
  tableY: number;
  motionPreference: MediaQueryList;
}

export function ConsoleAccessories(props: Props) {
  const { hardware, dims, lid } = props;
  const halfLid = dims ? dims.lidThickness / 2 : R;
  const front = dims ? dims.depth - dims.hingeRadius : FRONT;
  const lidWidth = (dims?.width ?? W) - (hardware.model === "phat" ? 0.46 : 0);
  const angle = dims ? THREE.MathUtils.degToRad(dims.maxAngle) : MAX_OPEN;
  return (
    <>
      {hardware.stickers.length > 0 && (
        <ShellStickers ids={hardware.stickers} placement={hardware.stickerPlacement} width={lidWidth} depth={front} height={halfLid}
          angle={angle} lid={lid} lite={!dims} />
      )}
      {(hardware.charms.length > 0 || hardware.strap) && <HangingAccessories key={hardware.model} {...props} />}
    </>
  );
}

function StrapHole({ position, outward }: StrapAttachment) {
  // Two small recesses and a cord folded through the bridge between them.
  return (
    <group position={position} rotation-y={Math.atan2(outward[0], outward[2])}>
      {[-0.08, 0.08].map((x) => (
        <mesh key={x} position={[x, 0, 0.027]} scale={[1, 0.74, 1]} raycast={NO_RAYCAST}>
          <circleGeometry args={[0.061, 16]} />
          <meshBasicMaterial color="#30282c" />
        </mesh>
      ))}
      <mesh position-z={0.105} rotation-x={-Math.PI / 2} raycast={NO_RAYCAST}>
        <torusGeometry args={[0.112, 0.024, 7, 18]} />
        <meshStandardMaterial color="#5c4f5a" roughness={0.85} />
      </mesh>
    </group>
  );
}

function HangingAccessories({ consoleRef, attachment, hardware, dims, lid, tableY, motionPreference }: Props) {
  const quality = useGraphics((s) => s.effective.physics);
  const passes = { full: 9, balanced: 6, simple: 3 }[quality];
  const worldGroup = useRef<THREE.Group>(null);
  const lines = useRef<THREE.InstancedMesh>(null);
  const { charms, strap } = hardware;
  const items = useMemo(() => {
    const chains = charms.map((_, i) => new Cord(CHAIN_LINKS, CHAIN_LENGTHS[i], CORD_COLLISION_RADIUS,
      CHARM_RADIUS, EYELET_Y, CHARM_HALF_THICKNESS));
    return charms.map((id, i) => ({
      id,
      geometry: createCharm(id),
      cord: chains[i],
      neighbours: chains.filter((_, j) => i !== j).map((cord) => cord.points[CHAIN_LINKS]),
      color: new THREE.Color(CORD_COLORS[i]),
      mesh: null as THREE.Mesh | null,
      needsReset: true,
    }));
  }, [charms]);
  const wrist = useMemo(() => strap ? {
    cord: new Cord(STRAP_LINKS, 0.59, 0.07),
    geometry: new LoopGeometry(strap, STRAP_LINKS),
    color: new THREE.Color(strap === "blue" ? "#526e96" : "#e18fa5"),
    needsReset: true,
  } : null, [strap]);
  const rest = useMemo(() => ({ matrix: new THREE.Matrix4(), opening: NaN }), [items, wrist]);
  useEffect(() => () => items.forEach(({ geometry }) => geometry.dispose()), [items]);
  useEffect(() => () => wrist?.geometry.dispose(), [wrist]);
  useLayoutEffect(() => {
    const cords = lines.current;
    if (!cords) return;
    let instance = 0;
    for (const { color } of items) {
      for (let i = 0; i < CHAIN_LINKS; i++) cords.setColorAt(instance++, color);
    }
    if (wrist) cords.setColorAt(instance, wrist.color);
    if (cords.instanceColor) cords.instanceColor.needsUpdate = true;
  }, [items, wrist]);

  const frame = useMemo(() => {
    const width = dims?.width ?? W;
    const radius = dims?.hingeRadius ?? R;
    const front = dims ? dims.depth - radius : FRONT;
    const depth = front + radius;
    const baseThickness = dims?.baseThickness ?? TB;
    const lidThickness = dims?.lidThickness ?? R * 2;
    const baseTop = dims ? -lidThickness / 2 : BASE_TOP;
    const localOut = new THREE.Vector3(...attachment.outward);
    return {
      angle: dims ? THREE.MathUtils.degToRad(dims.maxAngle) : MAX_OPEN,
      localOut,
      localAnchor: new THREE.Vector3(...attachment.position).addScaledVector(localOut, CORD_START),
      shells: [
        new RoundedShell(new THREE.Vector3(width / 2, baseThickness / 2, depth / 2), 0.22),
        new RoundedShell(new THREE.Vector3((width - (hardware.model === "phat" ? 0.46 : 0)) / 2, lidThickness / 2, front / 2), 0.24),
      ],
      baseOffset: new THREE.Matrix4().makeTranslation(0, baseTop - baseThickness / 2, depth / 2 - radius),
      lidOffset: new THREE.Matrix4().makeTranslation(0, 0, front / 2),
      transform: new THREE.Matrix4(),
      hinge: new THREE.Matrix4(),
      basis: new THREE.Matrix4(),
      rod: new THREE.Object3D(),
      anchor: new THREE.Vector3(),
      outward: new THREE.Vector3(),
      fan: new THREE.Vector3(),
      link: new THREE.Vector3(),
      eye: new THREE.Vector3(),
      up: new THREE.Vector3(),
      front: new THREE.Vector3(),
      right: new THREE.Vector3(),
      wristMatrix: new THREE.Matrix4(),
      wristOpening: undefined as number | undefined,
    };
  }, [dims, attachment, hardware.model]);

  useFrame((_, dt) => {
    const console = consoleRef.current;
    const world = worldGroup.current;
    const cords = lines.current;
    if (!console || !world || !cords?.count) return;
    console.updateWorldMatrix(true, false);
    const matrix = console.matrixWorld;
    const reduced = motionPreference.matches;
    const opening = dims ? Math.min(1, lid.current) : lid.current;
    if (reduced) {
      if (rest.opening === opening && rest.matrix.equals(matrix)) return;
      rest.opening = opening;
      rest.matrix.copy(matrix);
    } else {
      rest.opening = NaN;
    }
    world.matrix.copy(matrix).invert(); // Keep the falling cords in world space.
    world.matrixWorldNeedsUpdate = true;
    frame.hinge.makeRotationX(-frame.angle * opening);
    frame.shells[0].setTransform(frame.transform.multiplyMatrices(matrix, frame.baseOffset));
    frame.shells[1].setTransform(frame.transform.multiplyMatrices(matrix, frame.hinge).multiply(frame.lidOffset));
    frame.anchor.copy(frame.localAnchor).applyMatrix4(matrix);
    frame.outward.copy(frame.localOut).transformDirection(matrix);

    let instance = 0;
    let linksChanged = false;
    const drawLink = (a: THREE.Vector3, b: THREE.Vector3, radius: number) => {
      frame.link.subVectors(b, a);
      const length = frame.link.length();
      frame.rod.position.copy(a).lerp(b, 0.5);
      frame.rod.scale.set(radius, length + radius, radius);
      frame.rod.quaternion.setFromUnitVectors(UP, frame.link.multiplyScalar(1 / Math.max(length, 0.0001)));
      frame.rod.updateMatrix();
      const offset = instance * 16;
      if (frame.rod.matrix.elements.some((value, index) => Math.fround(value) !== cords.instanceMatrix.array[offset + index])) {
        cords.setMatrixAt(instance, frame.rod.matrix);
        linksChanged = true;
      }
      instance++;
    };

    // A reduced-motion cord follows the mount and contacts at the current pose,
    // including a directly manipulated lid. Reset also clears its stored velocity.
    items.forEach((item, i) => {
      if (reduced || item.needsReset) {
        frame.fan.copy(frame.outward).applyAxisAngle(UP, CHAIN_ANGLES[i]).addScaledVector(UP, -0.2).normalize();
        item.cord.reset(frame.anchor, frame.fan, tableY, frame.shells);
        if (!reduced) item.cord.impulse(frame.fan.multiplyScalar(32));
        item.needsReset = false;
      }
    });
    for (const { cord, mesh, neighbours } of items) {
      if (!mesh) continue;
      if (!reduced) cord.advance(dt, frame.anchor, tableY, frame.shells, neighbours, passes);

      const tip = cord.points[CHAIN_LINKS];
      frame.up.subVectors(cord.points[CHAIN_LINKS - 1], tip);
      if (reduced) frame.up.y = 0;
      frame.up.normalize();
      const flattened = reduced ? 1 : 1 - THREE.MathUtils.smoothstep(tip.y - tableY, CHARM_HALF_THICKNESS + 0.15, CHARM_RADIUS + 0.2);
      frame.front.set(0, flattened, 1 - flattened);
      frame.right.crossVectors(frame.up, frame.front);
      if (frame.right.lengthSq() < 0.001) frame.right.set(1, 0, 0);
      frame.right.normalize();
      frame.front.crossVectors(frame.right, frame.up).normalize();
      mesh.position.copy(tip);
      mesh.quaternion.setFromRotationMatrix(frame.basis.makeBasis(frame.right, frame.up, frame.front));
      frame.eye.copy(tip).addScaledVector(frame.up, EYELET_Y);
      for (let i = 1; i <= CHAIN_LINKS; i++) {
        drawLink(cord.points[i - 1], i === CHAIN_LINKS ? frame.eye : cord.points[i], CORD_RADIUS);
      }
    }
    if (wrist) {
      if (reduced || wrist.needsReset) {
        // Leave the fanned pendants room beside a stationary loop.
        const angle = !items.length ? -0.15 : reduced ? -Math.PI / 2 : 0.48;
        frame.fan.copy(frame.outward).applyAxisAngle(UP, angle);
        if (reduced) frame.fan.addScaledVector(UP, -0.2).normalize();
        wrist.cord.reset(frame.anchor, frame.fan, tableY, frame.shells);
        wrist.needsReset = false;
      }
      if (!reduced) wrist.cord.advance(dt, frame.anchor, tableY, frame.shells, undefined, passes);
      const shellMoved = frame.wristOpening === undefined || Math.abs(opening - frame.wristOpening) > SHELL_MOTION_TOLERANCE ||
        matrix.elements.some((value, i) => Math.abs(value - frame.wristMatrix.elements[i]) > SHELL_MOTION_TOLERANCE);
      if (shellMoved) {
        frame.wristMatrix.copy(matrix);
        frame.wristOpening = opening;
      }
      wrist.geometry.update(wrist.cord.points, frame.outward, tableY, frame.shells, shellMoved);
      drawLink(wrist.cord.points[0], wrist.cord.points[1], 0.056);
    }
    if (linksChanged) cords.instanceMatrix.needsUpdate = true;
  });

  const lineCount = charms.length * CHAIN_LINKS + (wrist ? 1 : 0);
  return (
    <>
      <StrapHole {...attachment} />
      <group ref={worldGroup} matrixAutoUpdate={false}>
        <instancedMesh ref={lines} args={[undefined, undefined, lineCount]} frustumCulled={false} raycast={NO_RAYCAST}>
          <cylinderGeometry args={[1, 1, 1, 8]} />
          <meshStandardMaterial roughness={0.85} />
        </instancedMesh>
        {items.map((item) => (
          <mesh key={item.id} ref={(mesh) => { item.mesh = mesh; }} geometry={item.geometry} castShadow raycast={NO_RAYCAST}>
            <meshStandardMaterial vertexColors metalness={0.12} roughness={0.37} />
          </mesh>
        ))}
        {wrist && (
          <mesh geometry={wrist.geometry} frustumCulled={false} castShadow raycast={NO_RAYCAST}>
            <meshStandardMaterial vertexColors roughness={strap === "blue" ? 0.92 : 0.52} />
          </mesh>
        )}
      </group>
    </>
  );
}
