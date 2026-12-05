/**
 * Adapts an EmulatorCore to the virtual console: frames go into the OS's two
 * 256×192 screen canvases, console Buttons and bottom-screen touches go to
 * the core. Independent of hardware/ and apps/: a GameApp (or the dev lab)
 * owns a GameHost and forwards App callbacks to it.
 */
import type { Button, Screens, TouchEvent } from "../os/types";
import { DS_H, DS_W, KEY, type EmulatorCore } from "./types";

export const BUTTON_KEYS: Record<Button, number> = {
  A: KEY.A,
  B: KEY.B,
  X: KEY.X,
  Y: KEY.Y,
  L: KEY.L,
  R: KEY.R,
  START: KEY.START,
  SELECT: KEY.SELECT,
  UP: KEY.UP,
  DOWN: KEY.DOWN,
  LEFT: KEY.LEFT,
  RIGHT: KEY.RIGHT,
};

export interface GameHostOptions {
  /** Present each frame immediately (lab) instead of waiting for the App's frame() (OS). */
  autoPresent?: boolean;
}

export class GameHost {
  private keys = 0;
  private touch = { down: false, x: 0, y: 0 };
  private top: ImageData;
  private bottom: ImageData;
  private changed = false;
  private off: (() => void) | null = null;
  /** Frames drawn into the screens. */
  framesShown = 0;

  constructor(
    readonly core: EmulatorCore,
    readonly screens: Screens,
    private opts: GameHostOptions = {},
  ) {
    this.top = new ImageData(DS_W, DS_H);
    this.bottom = new ImageData(DS_W, DS_H);
  }

  attach() {
    if (this.off) return;
    this.off = this.core.onFrame((top, bottom) => {
      // The core may reuse its buffers after this callback: copy now.
      this.top.data.set(top);
      this.bottom.data.set(bottom);
      this.screens.top.ctx.putImageData(this.top, 0, 0);
      this.screens.bottom.ctx.putImageData(this.bottom, 0, 0);
      this.framesShown++;
      if (this.opts.autoPresent) {
        this.screens.top.present();
        this.screens.bottom.present();
      } else {
        this.changed = true;
      }
    });
  }

  detach() {
    this.off?.();
    this.off = null;
    this.release();
  }

  /** For App.frame(): true once per new emulator frame drawn since the last call. */
  consumeChanged() {
    const c = this.changed;
    this.changed = false;
    return c;
  }

  button(b: Button, down: boolean) {
    const bit = BUTTON_KEYS[b];
    this.keys = down ? this.keys | bit : this.keys & ~bit;
    this.push();
  }

  /** Bottom-screen touch in logical pixels (as delivered by the OS). */
  touchEvent(e: TouchEvent) {
    if (e.phase === "up" || e.phase === "cancel") {
      this.touch = { ...this.touch, down: false };
    } else {
      const x = Math.max(0, Math.min(DS_W - 1, Math.floor(e.x)));
      const y = Math.max(0, Math.min(DS_H - 1, Math.floor(e.y)));
      this.touch = { down: true, x, y };
    }
    this.push();
  }

  cancelTouch() {
    this.touchEvent({ phase: "cancel", x: -1, y: -1 });
  }

  setLid(closed: boolean) {
    if (this.core.setLid) this.core.setLid(closed);
    else {
      this.keys = closed ? this.keys | KEY.LID : this.keys & ~KEY.LID;
      this.push();
    }
  }

  /** Release every input (focus loss, app switch). */
  release() {
    this.keys &= KEY.LID;
    this.touch = { down: false, x: 0, y: 0 };
    this.push();
  }

  private push() {
    this.core.setInput({ keys: this.keys, touch: { ...this.touch } });
  }
}
