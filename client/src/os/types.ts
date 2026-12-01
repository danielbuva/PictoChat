import type { Screen } from "../screens/Screen";

export type Button =
  | "A"
  | "B"
  | "X"
  | "Y"
  | "L"
  | "R"
  | "START"
  | "SELECT"
  | "UP"
  | "DOWN"
  | "LEFT"
  | "RIGHT";

export type TouchPhase = "down" | "move" | "up";

/** Touch in bottom-screen logical pixels (may be fractional / out of range during drags). */
export interface TouchEvent {
  phase: TouchPhase;
  x: number;
  y: number;
}

export interface Screens {
  top: Screen;
  bottom: Screen;
}

/**
 * The contract every piece of virtual software implements (system menu,
 * PictoChat, settings). Deliberately small: the OS owns screens and input
 * routing, apps own pixels.
 */
export interface App {
  readonly id: string;
  start(ctx: AppContext): void;
  stop(): void;
  /** Called every animation frame while active; return true if screens changed. */
  frame(dt: number, now: number): boolean;
  touch(e: TouchEvent): void;
  button(b: Button, down: boolean): void;
  /** Physical keyboard text entry (already filtered to printable chars). */
  text?(ch: string): void;
  /** True while the app wants the physical keyboard as a text device. */
  wantsText?(): boolean;
}

export interface AppContext {
  screens: Screens;
  /** Ask the OS to switch to another app (e.g. back to the menu). */
  launch(appId: string): void;
  sound(name: SoundName): void;
}

export type SoundName =
  | "tap"
  | "select"
  | "back"
  | "send"
  | "receive"
  | "join"
  | "leave"
  | "error"
  | "pen"
  | "key"
  | "boot";
