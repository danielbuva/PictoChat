import type { Group, PerspectiveCamera, Texture, Vector3, WebGLRenderer } from "three";

/** The photo composer gets the console alone. The cartridge shelf is a separate scene branch. */
export interface PhotoSource {
  gl: WebGLRenderer;
  console: Group;
  camera: PerspectiveCamera;
  target: Vector3;
  lcd: readonly [Texture, Texture];
  environment: Texture | null;
}

let source: (() => PhotoSource | undefined) | undefined;
export function registerPhotoSource(read: () => PhotoSource | undefined) {
  source = read;
  return () => { if (source === read) source = undefined; };
}
export function readPhotoSource() { return source?.(); }
