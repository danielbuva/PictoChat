import { useCallback, useLayoutEffect, useRef } from "react";
import type { Mesh } from "three";
import type { CartridgeRecord } from "../../library/types";
import { cartridgeGeometry, cartridgeMaterial } from "./cardGeometry";
import { createCardTexture } from "./labelTexture";

/** Use the same mesh on the tray, in hand, and in the slot. */
export default function CartridgeInHand({ record, artwork, meshRef }: {
  record: CartridgeRecord;
  artwork?: ImageBitmap;
  meshRef(mesh: Mesh | null): void;
}) {
  const mesh = useRef<Mesh>(null);
  const register = useRef(meshRef);
  register.current = meshRef;
  const attach = useCallback((object: Mesh | null) => {
    mesh.current = object;
    register.current(object);
  }, []);

  useLayoutEffect(() => {
    const object = mesh.current!;
    const texture = createCardTexture(record.label, record.labelColor, artwork);
    const material = cartridgeMaterial.clone();
    material.map = texture;
    object.material = material;
    return () => {
      object.material = cartridgeMaterial;
      material.dispose();
      texture.dispose();
    };
  }, [record.label, record.labelColor, artwork]);

  return <mesh name="Game card" ref={attach} geometry={cartridgeGeometry} material={cartridgeMaterial}
    dispose={null} castShadow receiveShadow />;
}
