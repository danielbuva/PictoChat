import { isDSiModel, type App, type AppContext, type Button, type TouchEvent } from "../types";
import { SCREEN_H, SCREEN_W } from "@dualscreen/shared";
import { useStore, type ConsoleModel } from "../../store/profile";
import { PRODUCT_NAME } from "../../brand";
import { duration, ease, motionMs, stagger, Tween } from "../../motion/tokens";
import { currentFirmwareDraw, firmwareDraw } from "../ui/loadFirmwareDraw";
import { textCenter } from "../ui/draw";

/**
 * Power-on sequence, after the original firmware's rhythm:
 *   1. backlight comes up on white screens with a start-up chime (no logos);
 *   2. the warning screen fades in — notice text on the top screen,
 *      "Touch the Touch Screen to continue." on the bottom;
 *   3. touch → fade to white → first-boot setup (if not configured) or the menu.
 *
 * The startup notice is also available from the native console setup dialog.
 */
export const BOOT_NOTICE = {
  heading: `Welcome to ${PRODUCT_NAME}`,
  body: [
    "Share private invitation links only with the people you want to join your room.",
    "Please take a break every hour, and be kind to everyone you chat with.",
  ],
};
const HEADING = BOOT_NOTICE.heading.toUpperCase();
const BODY = BOOT_NOTICE.body.map((paragraph) => paragraph.toUpperCase());
const PROMPT = "Touch the Touch Screen to continue.";

const LIGHT_UP = duration.medium;
const NOTICE = duration.long;

export class BootApp implements App {
  readonly id = "boot";
  #ctx!: AppContext;
  #elapsed = 0;
  #dsi = false;
  #done = false;
  #drawnLevel = -1;
  #drawnNotice = -1;
  #continueRequested = false;
  #pressed = false;
  #light = new Tween(LIGHT_UP);
  #notice = new Tween(NOTICE, ease.out);

  constructor(model = useStore.getState().hardware.model) {
    this.setModel(model);
  }

  setModel(model: ConsoleModel) {
    this.#dsi = isDSiModel(model);
    this.#drawnNotice = -1;
  }

  start(ctx: AppContext) {
    this.#ctx = ctx;
    this.#light.retarget(1, 0);
    this.#notice.retarget(1, motionMs(LIGHT_UP + stagger));
    ctx.sound("boot");
    firmwareDraw(() => { this.#drawnNotice = -1; });
  }
  stop() {}

  transitionCancelled() {
    this.#done = false;
  }

  frame(dt: number) {
    this.#elapsed += dt * 1000;
    if (this.#continueRequested) this.#advance();
    const level = Math.round(this.#light.value(this.#elapsed) * 255);
    if (level < 255) {
      if (level === this.#drawnLevel) return false;
      this.#drawnLevel = level;
      const { top, bottom } = this.#ctx.screens;
      const col = `rgb(${level},${level},${level})`;
      top.clear(col);
      bottom.clear(col);
      return true;
    }
    const alpha = Math.round(this.#notice.value(this.#elapsed) * 255);
    if (alpha === this.#drawnNotice) return false;
    this.#drawnNotice = alpha;
    const art = currentFirmwareDraw();
    if (art) {
      art.drawWelcome(this.#ctx.screens, this.#dsi, HEADING, BODY, PROMPT, alpha / 255);
    } else {
      const { top, bottom } = this.#ctx.screens;
      top.clear();
      bottom.clear();
      if (alpha) {
        textCenter(top.ctx, HEADING, SCREEN_W / 2, 84, "#303030");
        textCenter(bottom.ctx, PROMPT, SCREEN_W / 2, 90, "#303030");
      }
    }
    return true;
  }

  #advance() {
    if (this.#done || this.#elapsed < motionMs(LIGHT_UP + stagger + duration.short)) return;
    this.#done = true;
    this.#continueRequested = false;
    this.#ctx.sound("select");
    const configured = useStore.getState().profile.configured;
    this.#ctx.transition(configured ? "menu" : "setup");
  }

  /** Queue a native Continue activation if the boot warning has only just opened. */
  requestContinue() {
    this.#continueRequested = true;
    this.#advance();
    return () => { this.#continueRequested = false; };
  }

  touch(e: TouchEvent) {
    const inside = e.x >= 0 && e.x < SCREEN_W && e.y >= 0 && e.y < SCREEN_H;
    if (e.phase === "down") this.#pressed = inside;
    else if (e.phase === "up") {
      if (this.#pressed && inside) this.#advance();
      this.#pressed = false;
    }
  }
  cancelTouch() {
    this.#pressed = false;
  }
  button(b: Button, down: boolean) {
    // The firmware also accepts A/Start on this screen.
    if (down && (b === "A" || b === "START")) this.#advance();
  }
}
