import type * as THREE from "three";
import type { Button } from "../os/types";

/**
 * Contract between the scene and any console model (Lite, original, DSi, XL).
 * Units: centimetres. Origin: centre of the hinge axis, Y up, console front toward +Z.
 * The base lies in the XZ plane below the hinge; the lid rotates about the X axis.
 */
export interface ConsoleModelProps {
  topTexture: THREE.Texture;
  bottomTexture: THREE.Texture;
  /** 0 = closed, 1 = fully open. Read every frame (animated outside React). */
  lid: React.RefObject<number>;
  powered: boolean;
  /** Screen backlight 0..1 (dims during sleep / power-off fade). Read every frame. */
  backlight: React.RefObject<number>;
  /** Bottom touch-screen mesh, so input can raycast against it. */
  bottomScreenRef: React.RefObject<THREE.Mesh | null>;
  /** Buttons currently held (from any input source) — for visual depression. */
  held: ReadonlySet<Button>;
  onButton(b: Button, down: boolean): void;
  onPower(): void;
  onLidToggle(): void;
  colors: { shell: string; buttons: string };
}
