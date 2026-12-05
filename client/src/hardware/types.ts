import type { ComponentType } from "react";
import type { StylusPointer } from "./stylusPointer";
import type { LidDrag } from "./lidGrab";
import type { HardwareControl } from "./feedback";
import type * as THREE from "three";
import type { Button } from "../os/types";
import type { ClamshellDimensions } from "./models/dimensions";

/** Centre of the paired strap holes, in the console's hinge-local frame (cm). */
export interface StrapAttachment {
  position: [x: number, y: number, z: number];
  /** Horizontal unit normal where the cord exits the shell. */
  outward: [x: number, y: 0, z: number];
}

export interface CartridgeSlotGeometry {
  /** Centre of the opening in hinge-local centimetres. */
  position: [x: number, y: number, z: number];
  /** Perpendicular unit vectors in the same frame. */
  inward: [x: number, y: number, z: number];
  labelNormal: [x: number, y: number, z: number];
  /** Travel of the card's leading edge from the mouth to its seated position. */
  depth: number;
  /**
   * How a seated card comes out. "pull" (default): friction fit, the card is
   * pulled out (DS, DS Lite). "push": spring latch, press the card in and it
   * pops out (DSi, DSi XL, per Nintendo's DSi instructions).
   */
  release?: "pull" | "push";
}

export interface CartridgeSlots {
  ds: CartridgeSlotGeometry;
  gba?: CartridgeSlotGeometry;
}

export interface ConsoleModelDefinition {
  View: ComponentType<ConsoleModelProps>;
  dims?: ClamshellDimensions;
  strapAttachment: StrapAttachment;
  cartridgeSlots: CartridgeSlots;
}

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
  /** Power lamp transition, including the beginning of shutdown. */
  powerLamp: React.RefObject<number>;
  /** Powered but asleep (lid closed): the power LED breathes. */
  asleep?: boolean;
  /** Screen backlight 0..1 (dims during sleep / power-off fade). Read every frame. */
  backlight: React.RefObject<number>;
  /** Bottom touch-screen mesh, so input can raycast against it. */
  bottomScreenRef: React.RefObject<THREE.Mesh | null>;
  /** Buttons currently held (from any input source) — for visual depression. */
  held: ReadonlySet<Button>;
  onButton(b: Button, down: boolean, cancelled?: boolean, pointerId?: number): void;
  onControl?(control: HardwareControl, down: boolean): void;
  stylusPointer: StylusPointer;
  onStylusRest?(out: boolean): void;
  onPower(): void;
  /** Short press of a power/reset button while running. */
  onReset?(): void;
  onLidDrag: LidDrag;
  onLidTap(): void;
  /** A pointer is manipulating a part of the console (camera controls should ignore it). */
  onGrab?(active: boolean): void;
  /** Wake the scene when a control starts moving outside a canvas pointer event. */
  requestMotion?(): void;
  /** Sound volume 0..1. */
  volume?: number;
  onVolume?(v: number): void;
  onVolumeStep?(delta: number): void;
  colors: { shell: string; buttons: string; metalness?: number; inner?: string; lower?: string };
  /** Wireless radio status for models with a separate indicator. */
  wireless?: boolean;
  indicatorBrightness?: number;
}
