import { SCREEN_H, SCREEN_W } from "@dualscreen/shared";
import type { App, AppContext, Button } from "../types";
import { drawText, measure } from "../../screens/font";

/**
 * Shown when a running game's card is pulled out. Like the hardware, the only
 * way on is to power off; the save was already flushed by the game app.
 */
export class CardErrorApp implements App {
  readonly id = "card-error";
  private ctx!: AppContext;
  private drawn = false;

  start(ctx: AppContext) {
    this.ctx = ctx;
    ctx.sound("error");
  }
  stop() {}

  frame() {
    if (this.drawn) return false;
    this.drawn = true;
    const { top, bottom } = this.ctx.screens;
    top.clear("#000");
    bottom.clear("#000");
    const lines = ["An error has occurred.", "", "Hold down the POWER Button", "to turn the system off."];
    lines.forEach((l, i) => drawText(top.ctx, l, Math.round((SCREEN_W - measure(l)) / 2), 70 + i * 14, "#fff"));
    void SCREEN_H;
    return true;
  }

  touch() {}
  button(_b: Button, _down: boolean) {}
}
