import { FAVORITE_COLORS } from "@dualscreen/shared";
import { ScreenChange, type App, type AppContext, type Button, type TouchEvent } from "../types";
import { useStore } from "../../store/profile";
import { duration, prefersReducedMotion } from "../../motion/tokens";
import { inRect, SEARCH_CANCEL } from "../ui/nav";
import { currentFirmwareDraw, firmwareDraw } from "../ui/loadFirmwareDraw";

/**
 * DS Download Play in its only honest state for this project: searching for
 * nearby software that is never there (we host no downloadable games). This is
 * exactly what the real firmware shows when no host is in range; Cancel / B
 * returns to the menu.
 */
export class DownloadPlayApp implements App {
  readonly id = "download";
  #ctx!: AppContext;
  #t = 0;
  #pressed = false;
  #leaving = false;
  #drawnAccent?: string;
  #drawnStep = -1;
  #drawnPress = false;

  start(ctx: AppContext) {
    this.#ctx = ctx;
    firmwareDraw(() => { this.#drawnStep = -1; });
  }
  stop() {}

  frame(dt: number) {
    this.#t += dt * 1000;
    const accent = FAVORITE_COLORS[useStore.getState().profile.color] ?? FAVORITE_COLORS[0];
    const step = prefersReducedMotion() ? 3 : Math.floor(this.#t / duration.ceremony) % 4;
    const stepChanged = this.#drawnAccent !== accent || this.#drawnStep !== step;
    const { top, bottom } = this.#ctx.screens;
    if (!stepChanged && this.#drawnPress === this.#pressed) return ScreenChange.None;
    const art = currentFirmwareDraw();
    if (art) {
      if (stepChanged) art.drawSearchStatus(top.ctx, accent, step);
      art.drawSearch(bottom.ctx, accent, step, this.#pressed);
    } else {
      top.clear();
      bottom.clear();
    }
    this.#drawnStep = step;
    this.#drawnPress = this.#pressed;
    this.#drawnAccent = accent;
    return stepChanged ? ScreenChange.Both : ScreenChange.Bottom;
  }

  transitionCancelled() {
    this.#leaving = false;
  }

  #exit() {
    if (this.#leaving) return;
    this.#leaving = true;
    this.#ctx.sound("close");
    this.#ctx.transition("menu");
  }

  touch(e: TouchEvent) {
    if (e.phase === "down") this.#pressed = inRect(SEARCH_CANCEL, e.x, e.y);
    else if (e.phase === "up") {
      if (this.#pressed && inRect(SEARCH_CANCEL, e.x, e.y)) this.#exit();
      this.#pressed = false;
    } else if (e.phase === "cancel" || !inRect(SEARCH_CANCEL, e.x, e.y)) this.cancelTouch();
  }

  cancelTouch() {
    this.#pressed = false;
  }

  button(b: Button, down: boolean) {
    if (down && b === "B") this.#exit();
  }
}
