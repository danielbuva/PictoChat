import type { Ref } from "react";
import { BufferGeometry, Float32BufferAttribute, Path, Shape, ShapeGeometry, type Group, type Mesh } from "three";
import { CARD_HEIGHT, CARD_THICKNESS, CARD_WIDTH } from "./slot";

const noRaycast = () => null;
const mouthWidth = CARD_WIDTH + 0.08;
const mouthHeight = CARD_THICKNESS + 0.05;

function rectangle(path: Path, width: number, height: number) {
  path.moveTo(-width / 2, -height / 2);
  path.lineTo(width / 2, -height / 2);
  path.lineTo(width / 2, height / 2);
  path.lineTo(-width / 2, height / 2);
  path.closePath();
  return path;
}

const rimShape = new Shape();
rectangle(rimShape, mouthWidth + 0.14, mouthHeight + 0.1);
rimShape.holes.push(rectangle(new Path(), mouthWidth, mouthHeight));
const rim = new ShapeGeometry(rimShape);

const arrowShape = new Shape();
arrowShape.moveTo(-0.15, 0);
arrowShape.lineTo(0, 0.15);
arrowShape.lineTo(0.15, 0);
arrowShape.lineTo(0.15, -0.076);
arrowShape.lineTo(0, 0.066);
arrowShape.lineTo(-0.15, -0.076);
arrowShape.closePath();
const arrow = new ShapeGeometry(arrowShape);

function guideOutline() {
  const w = CARD_WIDTH / 2 + 0.15;
  const h = CARD_HEIGHT / 2 + 0.09;
  const length = 0.5;
  const vertices: number[] = [];
  for (const x of [-1, 1]) {
    for (const y of [-1, 1]) {
      vertices.push(x * (w - length), y * h, 0, x * w, y * h, 0);
      vertices.push(x * w, y * h, 0, x * w, y * (h - length), 0);
    }
  }
  return new BufferGeometry().setAttribute("position", new Float32BufferAttribute(vertices, 3));
}

const outline = guideOutline();

export function CartridgeSlot({ mouthRef, guideRef, ejectRef, powered, release = "pull" }: {
  mouthRef: Ref<Group>;
  guideRef: Ref<Group>;
  ejectRef: Ref<Mesh>;
  powered: boolean;
  /** The eject hint points out of the slot (pull) or into it (push latch). */
  release?: "pull" | "push";
}) {
  const hint = powered ? "#f2b471" : "#86d9ce";
  return (
    <>
      <group ref={mouthRef}>
        <group rotation={[-Math.PI / 2, 0, 0]}>
          <mesh geometry={rim} position-z={0.003} raycast={noRaycast}>
            <meshStandardMaterial color="#333638" roughness={0.72} />
          </mesh>
          <mesh raycast={noRaycast}>
            <planeGeometry args={[mouthWidth, mouthHeight]} />
            <meshBasicMaterial color="#141517" />
          </mesh>
        </group>
        <mesh ref={ejectRef} visible={false} position={[2.31, 0.28, -0.36]} rotation={[Math.PI, 0, 0]}>
          <circleGeometry args={[0.29, 24]} />
          <meshBasicMaterial color="#41484b" />
          <mesh geometry={arrow} position-z={0.002} rotation-z={release === "push" ? 0 : Math.PI} raycast={noRaycast}>
            <meshBasicMaterial color={hint} />
          </mesh>
        </mesh>
      </group>
      <group ref={guideRef} visible={false}>
        <lineSegments geometry={outline} position-z={-0.24} raycast={noRaycast} renderOrder={2}>
          <lineBasicMaterial color={hint} transparent opacity={0.7} depthTest={false} depthWrite={false} toneMapped={false} />
        </lineSegments>
      </group>
    </>
  );
}
