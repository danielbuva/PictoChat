import { FAVORITE_COLORS, SCREEN_H, SCREEN_W } from "@pictochat/shared";
import type { App, AppContext, Button, TouchEvent } from "../types";
import { useStore } from "../../store/profile";
import { drawBold, gridBg, iconWaves, mix, onColor, panel, rrectFill, textCenter } from "../ui/draw";
import { inRect } from "../ui/nav";

/**
 * DS Download Play in its only honest state for this project: searching for
 * nearby software that is never there (we host no downloadable games). This is
 * exactly what the real firmware shows when no host is in range; Cancel / B
 * returns to the menu.
 */
const CANCEL = { x: 6, y: 166, w: 70, h: 22 };

export class DownloadPlayApp implements App {
  readonly id = "download";
  private ctx!: AppContext;
  private t = 0;
  private pressed = false;
  private leaving = false;

  start(ctx: AppContext) {
    this.ctx = ctx;
  }
  stop() {}

  frame(dt: number) {
    this.t += dt;
    const accent = FAVORITE_COLORS[useStore.getState().profile.color] ?? FAVORITE_COLORS[0];
    const { top, bottom } = this.ctx.screens;
    const t = top.ctx;
    gridBg(t, SCREEN_W, SCREEN_H);
    t.fillStyle = accent;
    t.fillRect(0, 0, SCREEN_W, 18);
    drawBold(t, "DS Download Play", 6, 3, onColor(accent));
    panel(t, 24, 60, 208, 72, 6, "#ffffff", "#b4b4b4");
    textCenter(t, "Looking for software", 128, 78, "#303030");
    textCenter(t, "available for download...", 128, 92, "#303030");
    const dots = Math.floor(this.t * 2) % 4;
    textCenter(t, ".".repeat(dots) + " ".repeat(3 - dots), 128, 108, "#8a8a8a");

    const b = bottom.ctx;
    gridBg(b, SCREEN_W, SCREEN_H);
    const phase = Math.floor(this.t * 2.5) % 4;
    // Scaled-up waves: draw the icon at 1x in the centre (crisp), with a soft halo.
    rrectFill(b, 104, 56, 48, 48, 10, mix(accent, "#ffffff", 0.85));
    iconWaves(b, 119, 66, accent, phase);
    textCenter(b, "Searching...", 128, 116, "#8a8a8a");
    rrectFill(b, CANCEL.x + 1, CANCEL.y + 2, CANCEL.w, CANCEL.h, 5, "#d8d8d8");
    panel(b, CANCEL.x, CANCEL.y, CANCEL.w, CANCEL.h, 5, this.pressed ? mix(accent, "#ffffff", 0.6) : "#fdfdfd", "#a8a8a8");
    textCenter(b, "Cancel", CANCEL.x + CANCEL.w / 2, CANCEL.y + 5, "#303030");
    return true;
  }

  private exit() {
    if (this.leaving) return;
    this.leaving = true;
    this.ctx.sound("back");
    this.ctx.transition("menu", { color: "#fff" });
  }

  touch(e: TouchEvent) {
    if (e.phase === "down") this.pressed = inRect(CANCEL, e.x, e.y);
    else if (e.phase === "up") {
      if (this.pressed && inRect(CANCEL, e.x, e.y)) this.exit();
      this.pressed = false;
    }
  }

  button(b: Button, down: boolean) {
    if (down && b === "B") this.exit();
  }
}
