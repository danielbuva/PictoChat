import type { BufferAttribute, InterleavedBufferAttribute, Material, Mesh, Object3D, Texture } from "three";

const MIB = 1024 ** 2;

/** The optional second assembly needs positive memory headroom. Unknown devices remount. */
export function retentionBudget(deviceGiB?: number, heap?: { jsHeapSizeLimit: number; usedJSHeapSize: number }) {
  if (!deviceGiB || deviceGiB < 4) return 0;
  const cap = (deviceGiB >= 8 ? 128 : 64) * MIB;
  // Leave at least three quarters of free JS heap available for the live app and games.
  return heap ? Math.max(0, Math.min(cap, (heap.jsHeapSizeLimit - heap.usedJSHeapSize) / 4)) : cap;
}

/** Conservative body payload estimate. Count shared buffers and textures only once. */
export function bodyMemory(root: Object3D, sharedScreens: readonly Texture[]) {
  const buffers = new Set<BufferAttribute | InterleavedBufferAttribute["data"]>();
  const textures = new Set(sharedScreens);
  const materials = new Set<Material>();
  let geometryBytes = 0;
  let textureBytes = 0;
  const attribute = (value: BufferAttribute | InterleavedBufferAttribute | null) => {
    if (!value) return;
    const buffer = "data" in value ? value.data : value;
    if (!buffers.has(buffer)) {
      buffers.add(buffer);
      geometryBytes += buffer.array.byteLength;
    }
  };
  root.traverse((node) => {
    const mesh = node as Mesh;
    if (!mesh.isMesh) return;
    attribute(mesh.geometry.index);
    Object.values(mesh.geometry.attributes).forEach(attribute);
    if ("instanceMatrix" in mesh) attribute(mesh.instanceMatrix as BufferAttribute);
    if ("instanceColor" in mesh) attribute(mesh.instanceColor as BufferAttribute | null);
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (materials.has(material)) continue;
      materials.add(material);
      for (const value of Object.values(material)) {
        const texture = value as Texture | undefined;
        if (!texture?.isTexture || textures.has(texture)) continue;
        textures.add(texture);
        const image = texture.image as { width: number; height: number } | undefined;
        if (image) textureBytes += Math.ceil(image.width * image.height * 4 * (texture.generateMipmaps ? 4 / 3 : 1));
      }
    }
  });
  // Budget for CPU-side storage as well as the matching GPU upload.
  return { geometryBytes, textureBytes, estimatedBytes: 2 * (geometryBytes + textureBytes) };
}
