import { FAVORITE_COLORS, NICKNAME_MAX, SCREEN_W } from "@pictochat/shared";
import type { App, AppContext, Button, TouchEvent } from "../types";
import { drawText, measure } from "../../screens/font";
import { useStore } from "../../store/profile";

/**
 * System settings → User: nickname + favourite colour.
 * (Birthday, message, date/time are layered on by the settings work item.)
 */
export class SettingsApp implements App {
  readonly id = "settings";
  private ctx!: AppContext;
  private dirty = true;
  private blink = 0;
  private name = "";

  start(ctx: AppContext) {
    this.ctx = ctx;
    this.name = useStore.getState().profile.nickname;
  }
  stop() {
    this.commit();
  }

  private commit() {
    const n = this.name.trim();
    if (n) useStore.getState().setProfile({ nickname: n, configured: true });
  }

  wantsText() {
    return true;
  }

  text(ch: string) {
    if (ch === "\b") this.name = Array.from(this.name).slice(0, -1).join("");
    else if (ch === "\n") {
      this.commit();
      this.ctx.sound("select");
      this.ctx.launch("menu");
      return;
    } else if (Array.from(this.name).length < NICKNAME_MAX) this.name += ch;
    this.ctx.sound("key");
    this.dirty = true;
  }

  frame(dt: number) {
    this.blink += dt;
    if (this.blink > 0.5) {
      this.blink = 0;
      this.dirty = true;
    }
    if (!this.dirty) return false;
    this.dirty = false;
    const { top, bottom } = this.ctx.screens;
    const p = useStore.getState().profile;
    top.clear("#fff");
    const t = top.ctx;
    t.fillStyle = FAVORITE_COLORS[p.color];
    t.fillRect(0, 0, SCREEN_W, 14);
    drawText(t, "User Settings", 4, 1, "#fff");
    drawText(t, "Nickname", 16, 30, "#8a8a8a");
    t.fillStyle = "#f2f2f2";
    t.fillRect(16, 44, 120, 16);
    drawText(t, this.name, 20, 46, "#3c3c3c");
    if (Math.floor(performance.now() / 500) % 2 === 0) {
      t.fillStyle = "#3c3c3c";
      t.fillRect(20 + measure(this.name), 46, 1, 12);
    }
    drawText(t, "Type on your keyboard to change it.", 16, 70, "#8a8a8a");
    drawText(t, "Favorite color", 16, 100, "#8a8a8a");

    bottom.clear("#fff");
    const b = bottom.ctx;
    drawText(b, "Choose your favorite color.", 8, 6, "#3c3c3c");
    FAVORITE_COLORS.forEach((c, i) => {
      const x = 32 + (i % 4) * 50;
      const y = 26 + Math.floor(i / 4) * 34;
      b.fillStyle = i === p.color ? "#3c3c3c" : "#d0d0d0";
      b.fillRect(x - 2, y - 2, 44, 30);
      b.fillStyle = c;
      b.fillRect(x, y, 40, 26);
    });
    b.fillStyle = "#f2f2f2";
    b.fillRect(180, 168, 70, 20);
    drawText(b, "OK", 180 + (70 - measure("OK")) / 2, 172, "#3c3c3c");
    return true;
  }

  touch(e: TouchEvent) {
    if (e.phase !== "down") return;
    for (let i = 0; i < 16; i++) {
      const x = 32 + (i % 4) * 50;
      const y = 26 + Math.floor(i / 4) * 34;
      if (e.x >= x - 2 && e.x < x + 42 && e.y >= y - 2 && e.y < y + 28) {
        useStore.getState().setProfile({ color: i });
        this.ctx.sound("tap");
        this.dirty = true;
      }
    }
    if (e.x >= 180 && e.y >= 168) this.text("\n");
  }

  button(b: Button, down: boolean) {
    if (down && (b === "B" || b === "A")) {
      this.commit();
      this.ctx.sound(b === "A" ? "select" : "back");
      this.ctx.launch("menu");
    }
  }
}
