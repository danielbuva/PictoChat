import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import type { Group } from "three";
import { canvasTexture } from "../geometry";
import type { StickerId } from "./catalog";
import { drawSticker } from "./stickerArt";
import type { StickerPlacement } from "./placement";

export function ShellStickers({ ids, placement, width, depth, height, angle, lid, lite }: {
  ids: readonly StickerId[];
  placement?: StickerPlacement;
  width: number;
  depth: number;
  height: number;
  angle: number;
  lid: RefObject<number>;
  lite: boolean;
}) {
  const hinge = useRef<Group>(null);
  const texture = useMemo(() => canvasTexture(768, 448, (g) => {
    g.scale(768 / width, 448 / depth);
    for (const id of ids) drawSticker(g, id, width, depth, placement?.[id]);
  }), [ids, placement, width, depth]);
  useEffect(() => () => texture.dispose(), [texture]);
  useFrame(() => {
    if (hinge.current) hinge.current.rotation.x = -angle * (lite ? lid.current : Math.min(1, lid.current));
  });
  return (
    <group ref={hinge}>
      <mesh position={[0, height + 0.004, depth / 2]} rotation={[-Math.PI / 2, 0, Math.PI]} receiveShadow raycast={() => null}>
        <planeGeometry args={[width, depth]} />
        <meshStandardMaterial map={texture} alphaTest={0.5} roughness={0.73} />
      </mesh>
    </group>
  );
}
