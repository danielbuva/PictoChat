import { LibraryError } from "./types";

export const MAX_ARTWORK_SIZE = 4 * 1024 * 1024;

export async function artworkBlob(blob: Blob): Promise<Blob> {
  if (blob.size <= MAX_ARTWORK_SIZE) {
    const bytes = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
    const matches = (offset: number, signature: number[]) => signature.every((byte, i) => bytes[offset + i] === byte);
    if (matches(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return blob.slice(0, blob.size, "image/png");
    if (matches(0, [0xff, 0xd8, 0xff])) return blob.slice(0, blob.size, "image/jpeg");
    if (matches(0, [0x52, 0x49, 0x46, 0x46]) && matches(8, [0x57, 0x45, 0x42, 0x50])) {
      return blob.slice(0, blob.size, "image/webp");
    }
  }
  throw new LibraryError("invalid_artwork", "Artwork must be a PNG, JPEG, or WebP image of at most 4 MiB.");
}
