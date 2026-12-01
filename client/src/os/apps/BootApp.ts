import type { App, AppContext } from "../types";
import { drawText, measure } from "../../screens/font";
import { SCREEN_H, SCREEN_W } from "@pictochat/shared";

/** Power-on: both screens fade up from white with a short chime, then the system menu. */
export class BootApp implements App {
  readonly id = "boot";
  private ctx!: AppContext;
  private t = 0;
  private done = false;

  start(ctx: AppContext) {
    this.ctx = ctx;
    ctx.sound("boot");
  }
  stop() {}

  frame(dt: number) {
    this.t += dt;
    const { top, bottom } = this.ctx.screens;
    top.clear("#fff");
    bottom.clear("#fff");
    const a = Math.min(1, this.t / 0.6);
    const msg = "Touch the Touch Screen to continue.";
    top.ctx.globalAlpha = a;
    const title = "PICTOCHAT";
    drawText(top.ctx, title, (SCREEN_W - measure(title)) / 2, 80, "#3c3c3c");
    drawText(top.ctx, "unofficial fan recreation", (SCREEN_W - measure("unofficial fan recreation")) / 2, 96, "#8a8a8a");
    top.ctx.globalAlpha = 1;
    if (this.t > 0.8 && Math.floor(this.t * 2) % 2 === 0) drawText(bottom.ctx, msg, (SCREEN_W - measure(msg)) / 2, SCREEN_H / 2 - 6, "#3c3c3c");
    if (this.t > 4 && !this.done) this.advance();
    return true;
  }

  private advance() {
    if (this.done) return;
    this.done = true;
    this.ctx.sound("select");
    this.ctx.launch("menu");
  }

  touch(e: { phase: string }) {
    if (e.phase === "down" && this.t > 0.3) this.advance();
  }
  button(_b: string, down: boolean) {
    if (down && this.t > 0.3) this.advance();
  }
}
