import type { App, AppContext, Button, TouchEvent } from "../types";
import { drawText, measure } from "../../screens/font";
import { SCREEN_W } from "@pictochat/shared";
import { useStore } from "../../store/profile";
import { FAVORITE_COLORS } from "@pictochat/shared";

const ITEMS = [
  { id: "pictochat", label: "PictoChat", rect: { x: 16, y: 40, w: 224, h: 40 } },
  { id: "settings", label: "Settings", rect: { x: 16, y: 92, w: 224, h: 40 } },
];

/** System menu (DS / DS Lite style). Only real, working entries — no filler apps. */
export class MenuApp implements App {
  readonly id = "menu";
  private ctx!: AppContext;
  private sel = 0;
  private pressed: number | null = null;
  private lastMinute = -1;
  private dirty = true;

  start(ctx: AppContext) {
    this.ctx = ctx;
  }
  stop() {}

  frame() {
    const now = new Date();
    if (now.getSeconds() !== this.lastMinute) {
      this.lastMinute = now.getSeconds();
      this.dirty = true;
    }
    if (!this.dirty) return false;
    this.dirty = false;
    this.render(now);
    return true;
  }

  private render(now: Date) {
    const { top, bottom } = this.ctx.screens;
    const p = useStore.getState().profile;
    const accent = FAVORITE_COLORS[p.color];
    const t = top.ctx;
    top.clear("#fff");
    t.fillStyle = accent;
    t.fillRect(0, 0, SCREEN_W, 14);
    drawText(t, p.nickname, 4, 1, "#fff");
    const hh = String(now.getHours()).padStart(2, "0");
    const mm = String(now.getMinutes()).padStart(2, "0");
    const colon = now.getSeconds() % 2 === 0 ? ":" : " ";
    drawText(t, `${now.getMonth() + 1}/${now.getDate()}`, SCREEN_W - 70, 1, "#fff");
    drawText(t, `${hh}${colon}${mm}`, SCREEN_W - 30, 1, "#fff");
    drawCalendar(t, now, accent);
    drawClock(t, now, 196, 100);

    const b = bottom.ctx;
    bottom.clear("#fff");
    ITEMS.forEach((it, i) => {
      const r = it.rect;
      const on = i === this.sel;
      b.fillStyle = this.pressed === i ? "#dde8f4" : "#f6f6f6";
      b.fillRect(r.x, r.y, r.w, r.h);
      b.fillStyle = on ? accent : "#a0a0a0";
      b.fillRect(r.x, r.y, r.w, 1);
      b.fillRect(r.x, r.y + r.h - 1, r.w, 1);
      b.fillRect(r.x, r.y, 1, r.h);
      b.fillRect(r.x + r.w - 1, r.y, 1, r.h);
      if (on) {
        b.fillRect(r.x + 1, r.y + 1, r.w - 2, 1);
        b.fillRect(r.x + 1, r.y + r.h - 2, r.w - 2, 1);
      }
      drawText(b, it.label, r.x + (r.w - measure(it.label)) / 2, r.y + 14, "#3c3c3c");
    });
  }

  touch(e: TouchEvent) {
    const idx = ITEMS.findIndex((it) => e.x >= it.rect.x && e.y >= it.rect.y && e.x < it.rect.x + it.rect.w && e.y < it.rect.y + it.rect.h);
    if (e.phase === "down") {
      this.pressed = idx >= 0 ? idx : null;
      if (idx >= 0) {
        this.sel = idx;
        this.ctx.sound("tap");
      }
    } else if (e.phase === "up") {
      if (this.pressed !== null && idx === this.pressed) this.open(idx);
      this.pressed = null;
    }
    this.dirty = true;
  }

  button(b: Button, down: boolean) {
    if (!down) return;
    if (b === "UP" || b === "DOWN") {
      this.sel = (this.sel + (b === "UP" ? ITEMS.length - 1 : 1)) % ITEMS.length;
      this.ctx.sound("tap");
    }
    if (b === "A" || b === "START") this.open(this.sel);
    this.dirty = true;
  }

  private open(i: number) {
    this.ctx.sound("select");
    this.ctx.launch(ITEMS[i].id);
  }
}

function drawCalendar(c: CanvasRenderingContext2D, now: Date, accent: string) {
  const x0 = 8;
  const y0 = 30;
  const first = new Date(now.getFullYear(), now.getMonth(), 1).getDay();
  const days = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  drawText(c, `${now.getFullYear()} / ${now.getMonth() + 1}`, x0 + 40, y0 - 12, "#3c3c3c");
  for (let d = 1; d <= days; d++) {
    const cell = first + d - 1;
    const cx = x0 + (cell % 7) * 20;
    const cy = y0 + Math.floor(cell / 7) * 14 + 4;
    if (d === now.getDate()) {
      c.fillStyle = accent;
      c.fillRect(cx - 1, cy - 1, 18, 13);
    }
    const col = d === now.getDate() ? "#fff" : cell % 7 === 0 ? "#d23c3c" : cell % 7 === 6 ? "#2a63c8" : "#3c3c3c";
    drawText(c, String(d), cx + (16 - measure(String(d))) / 2, cy, col);
  }
}

function drawClock(c: CanvasRenderingContext2D, now: Date, cx: number, cy: number) {
  const r = 40;
  c.fillStyle = "#f2f2f2";
  for (let y = -r; y <= r; y++) {
    const w = Math.floor(Math.sqrt(r * r - y * y));
    c.fillRect(cx - w, cy + y, w * 2, 1);
  }
  const hand = (ang: number, len: number, color: string) => {
    c.fillStyle = color;
    for (let i = 0; i < len; i++) c.fillRect(Math.round(cx + Math.sin(ang) * i), Math.round(cy - Math.cos(ang) * i), 2, 2);
  };
  for (let h = 0; h < 12; h++) {
    const a = (h / 12) * Math.PI * 2;
    c.fillStyle = "#8a8a8a";
    c.fillRect(Math.round(cx + Math.sin(a) * (r - 5)), Math.round(cy - Math.cos(a) * (r - 5)), 2, 2);
  }
  const s = now.getSeconds();
  const m = now.getMinutes() + s / 60;
  const h = (now.getHours() % 12) + m / 60;
  hand((h / 12) * Math.PI * 2, 20, "#3c3c3c");
  hand((m / 60) * Math.PI * 2, 30, "#3c3c3c");
  hand((s / 60) * Math.PI * 2, 32, "#d23c3c");
}
