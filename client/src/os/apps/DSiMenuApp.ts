import { FAVORITE_COLORS, SCREEN_H, SCREEN_W } from "@dualscreen/shared";
import { CHAT_NAME } from "../../brand";
import { drawText } from "../../screens/font";
import { useStore, type SystemSettings } from "../../store/profile";
import { system } from "../System";
import { alarmDue, pad2 } from "../time";
import type { App, AppContext, Button, TouchEvent } from "../types";
import {
  clampOffset, easeOffset, hitSlot, ICON_SIZE, releaseSlot, ROW,
  selectedSlot, SLOT_COUNT, SLOT_STEP, slotRect, STRIP, stripOffset,
} from "../ui/dsiCarousel";
import { DSI_INK, dsiSilver } from "../ui/dsiDraw";
import {
  arrowDown, gridBg, iconAlarm, iconBattery, iconCard, iconChat, iconSettings, line, mix, onColor, panel, textCenter,
} from "../ui/draw";
import { inRect } from "../ui/nav";

interface Entry {
  id: string;
  title: string;
  icon: (c: CanvasRenderingContext2D, x: number, y: number, color: string) => void;
  color: string;
}

const BUILT_IN: readonly Entry[] = [
  { id: "picturechat", title: CHAT_NAME, icon: iconChat, color: "#486ab5" },
  { id: "settings", title: "System Settings", icon: iconSettings, color: "#435973" },
];

/** Like the DSi menu, an inserted DS card appears as the first icon. */
function appList(): readonly Entry[] {
  const card = system.cartridge;
  if (!card || !system.hasApp("game")) return BUILT_IN;
  return [{ id: "game", title: card.label, icon: iconCard, color: "#5a6b7a" }, ...BUILT_IN];
}

const START = { x: 96, y: 148, w: 64, h: 22 };
const ANIMATION_TIME = 0.28;
const openingRise = (age: number) => Math.round(24 * Math.max(0, 1 - age / ANIMATION_TIME) ** 2);
let lastSelection = 0;
let lastAlarmKey: string | null = null;

interface Gesture {
  area: "row" | "strip" | "start";
  x: number;
  y: number;
  offset: number;
  hit: number | null;
  moved: boolean;
  lastX: number;
  lastTime: number;
  velocity: number;
}

export class DSiMenuApp implements App {
  readonly menuStyle = "dsi";
  readonly id = "menu";
  private ctx!: AppContext;
  private selection = lastSelection;
  private offset = this.selection * SLOT_STEP;
  private gesture: Gesture | null = null;
  private age = 0;
  private launchAge: number | null = null;
  private ringing = 0;
  private ringBeep = 0;
  private alarmMinute = -1;
  private drawnNickname?: string;
  private drawnAccent?: string;
  private drawnAlarm?: SystemSettings["alarm"];
  private dirty = true;

  private offSystem: (() => unknown) | null = null;
  private drawnCard: string | null = null;

  start(ctx: AppContext) {
    this.ctx = ctx;
    this.dirty = true;
    this.drawnCard = system.cartridge?.cartridgeId ?? null;
    // Redraw when a card is inserted or pulled while the menu is open.
    this.offSystem = system.subscribe(() => {
      const id = system.cartridge?.cartridgeId ?? null;
      if (id !== this.drawnCard) {
        this.drawnCard = id;
        // The list changed shape: land on the first icon (the card, if any).
        this.selection = 0;
        this.offset = 0;
        this.dirty = true;
      }
    });
  }

  stop() {
    lastSelection = this.selection;
    this.offSystem?.();
  }

  menuSelection() {
    return appList()[this.selection]?.id;
  }

  restoreMenuSelection(id: string | undefined) {
    const index = appList().findIndex((item) => item.id === id);
    if (index >= 0) this.selection = index;
    this.offset = this.selection * SLOT_STEP;
    this.age = ANIMATION_TIME;
  }

  frame(dt: number) {
    const previousRise = openingRise(this.age);
    this.age += dt;
    const rise = openingRise(this.age);
    const previousOffset = this.offset;
    if (!this.gesture) this.offset = easeOffset(this.offset, this.selection * SLOT_STEP, dt);
    const now = system.now();
    const { profile, settings } = useStore.getState();
    const minute = Math.floor(now.getTime() / 60000);
    const minuteChanged = minute !== this.alarmMinute;
    const wasRinging = this.ringing > 0;
    if (minuteChanged) {
      this.alarmMinute = minute;
      const key = alarmDue(settings.alarm, now, lastAlarmKey);
      if (key) {
        lastAlarmKey = key;
        this.cancelTouch();
        this.ringing = 60;
        this.ringBeep = 0;
      }
    }
    if (this.ringing > 0) {
      this.ringing -= dt;
      this.ringBeep -= dt;
      if (this.ringBeep <= 0 && system.awake) {
        this.ctx.sound("alarm");
        this.ringBeep = 1;
      }
    }
    const previousLaunchAge = this.launchAge;
    const launching = previousLaunchAge !== null && previousLaunchAge < ANIMATION_TIME;
    if (launching) this.launchAge = Math.min(ANIMATION_TIME, previousLaunchAge + dt);
    const accent = FAVORITE_COLORS[profile.color] ?? FAVORITE_COLORS[0];
    const alarm = this.ringing > 0 ? settings.alarm : undefined;
    if (!this.dirty && !minuteChanged && previousRise === rise && previousOffset === this.offset &&
      previousLaunchAge === this.launchAge && wasRinging === (this.ringing > 0) &&
      this.drawnAlarm === alarm && this.drawnNickname === profile.nickname && this.drawnAccent === accent) return false;

    this.dirty = false;
    this.drawnNickname = profile.nickname;
    this.drawnAccent = accent;
    this.drawnAlarm = alarm;
    this.drawTop(now, profile.nickname);
    this.drawBottom(accent, rise, alarm);
    if (launching && this.launchAge === ANIMATION_TIME) {
      this.ctx.transition(appList()[this.selection].id, { duration: 0.16 });
    }
    return true;
  }

  private drawTop(now: Date, nickname: string) {
    const c = this.ctx.screens.top.ctx;
    // A neutral field for the title, in place of a camera photo.
    gridBg(c, SCREEN_W, SCREEN_H, "#eff3f6", "#e8edf2", 8, 20);
    dsiSilver(c, 0, 0, SCREEN_W, 20);
    c.fillStyle = "#a9b5c0";
    c.fillRect(0, 19, SCREEN_W, 1);
    drawText(c, nickname, 8, 4, DSI_INK);
    textCenter(c, `${pad2(now.getMonth() + 1)}/${pad2(now.getDate())}`, 163, 4, DSI_INK);
    textCenter(c, `${pad2(now.getHours())}:${pad2(now.getMinutes())}`, 202, 4, DSI_INK);
    iconBattery(c, 232, 6, DSI_INK, 1);

    const app = appList()[this.selection];
    panel(c, 21, 114, 214, 48, 8, "#e0e7ee");
    panel(c, 21, 112, 214, 48, 8, "#ffffff", "#bac7d2");
    if (app) {
      app.icon(c, 37, 127, app.color);
      drawText(c, app.title, 68, 129, DSI_INK);
    } else {
      textCenter(c, "Empty slot", SCREEN_W / 2, 129, "#657584");
    }
  }

  private drawBottom(accent: string, rise: number, alarm?: SystemSettings["alarm"]) {
    const c = this.ctx.screens.bottom.ctx;
    const app = appList()[this.selection];
    const focus = mix(accent, "#303948", 0.24);
    dsiSilver(c, 0, 0, SCREEN_W, SCREEN_H);
    panel(c, STRIP.x - 4, STRIP.y - 2, STRIP.w + 8, STRIP.h + 4, 8, "#f2f5f8", "#b1bdc8");
    const cell = STRIP.w / SLOT_COUNT;
    for (let i = 0; i < SLOT_COUNT; i++) {
      const x = Math.round(STRIP.x + i * cell);
      panel(c, x + 1, STRIP.y + 7, cell - 2, 10, 2, appList()[i] ? "#9faebd" : "#dbe2e9");
    }
    const thumbX = STRIP.x + (this.offset / SLOT_STEP) * cell;
    panel(c, thumbX, STRIP.y + 4, cell, 16, 3, mix(accent, "#ffffff", 0.32), focus);

    gridBg(c, SCREEN_W, ROW.y + ROW.h, "#eaf0f4", "#e3ebf1", 8, ROW.y);
    c.fillStyle = "#b8c5d0";
    c.fillRect(0, ROW.y, SCREEN_W, 1);
    c.fillRect(0, ROW.y + ROW.h - 1, SCREEN_W, 1);

    const launch = Math.min(1, (this.launchAge ?? 0) / ANIMATION_TIME);
    arrowDown(c, 128, 75 + rise, focus, 5);
    for (let i = 0; i < SLOT_COUNT; i++) {
      const rect = slotRect(i, this.offset);
      if (rect.x >= SCREEN_W || rect.x + rect.w <= 0) continue;
      const entry = appList()[i];
      const centered = i === this.selection;
      const x = rect.x;
      const y = rect.y + rise - (centered ? Math.round(Math.sin(launch * Math.PI / 2) * 20) : 0);
      if (centered) panel(c, x - 4, y - 4, ICON_SIZE + 8, ICON_SIZE + 8, 9, accent, focus);
      panel(c, x, y + 2, ICON_SIZE, ICON_SIZE, 6, "#b8c6d2");
      panel(c, x, y, ICON_SIZE, ICON_SIZE, 6, entry ? "#ffffff" : "#dbe4eb", "#a4b4c1");
      if (entry) {
        entry.icon(c, x + 13, y + 13, entry.color);
      } else {
        // Open box mark, drawn from lines to keep empty cells distinct.
        const col = "#879baa";
        line(c, x + 13, y + 19, x + 22, y + 15, 1, col);
        line(c, x + 22, y + 15, x + 31, y + 19, 1, col);
        line(c, x + 13, y + 19, x + 22, y + 23, 1, col);
        line(c, x + 31, y + 19, x + 22, y + 23, 1, col);
        line(c, x + 13, y + 20, x + 13, y + 26, 1, col);
        line(c, x + 31, y + 20, x + 31, y + 26, 1, col);
        line(c, x + 13, y + 26, x + 22, y + 30, 1, col);
        line(c, x + 31, y + 26, x + 22, y + 30, 1, col);
        line(c, x + 22, y + 23, x + 22, y + 30, 1, col);
      }
    }
    if (app && this.gesture?.area !== "strip" && Math.abs(this.offset - this.selection * SLOT_STEP) < 4) {
      const fill = this.gesture?.area === "start" || launch > 0 ? focus : accent;
      panel(c, START.x, START.y + rise, START.w, START.h, 6, fill, focus);
      textCenter(c, "START", 128, START.y + rise + 5, onColor(fill));
    }

    if (launch > 0) {
      c.save();
      c.globalAlpha = launch * 0.38;
      c.fillStyle = "#ffffff";
      c.fillRect(0, 0, SCREEN_W, SCREEN_H);
      c.restore();
    }
    if (alarm) {
      panel(c, 48, 60, 160, 64, 6, "#ffffff", focus, 2);
      iconAlarm(c, 120, 68, focus, true);
      const { hour, minute } = alarm;
      textCenter(c, `Alarm  ${pad2(hour)}:${pad2(minute)}`, 128, 89, DSI_INK);
      textCenter(c, "Touch the screen to stop.", 128, 105, DSI_INK);
    }
  }

  private select(index: number) {
    if (index === this.selection) return;
    this.selection = index;
    this.dirty = true;
    this.ctx.sound("tap");
  }

  private open() {
    if (!appList()[this.selection] || this.launchAge !== null) return;
    this.offset = this.selection * SLOT_STEP;
    this.launchAge = 0;
    this.dirty = true;
    this.ctx.sound("select");
  }

  private stopAlarm() {
    if (this.ringing <= 0) return false;
    this.ringing = 0;
    this.dirty = true;
    this.ctx.sound("back");
    return true;
  }

  cancelTouch() {
    if (!this.gesture) return;
    this.select(selectedSlot(this.offset));
    this.gesture = null;
    this.dirty = true;
  }

  touch(e: TouchEvent) {
    if (this.age < ANIMATION_TIME || this.launchAge !== null) return;
    if (e.phase === "cancel") return this.cancelTouch();
    const time = e.timeStamp ?? performance.now();
    if (e.phase === "down") {
      if (this.stopAlarm()) return;
      const settled = Math.abs(this.offset - this.selection * SLOT_STEP) < 4;
      const area = inRect(STRIP, e.x, e.y) ? "strip"
        : settled && appList()[this.selection] && inRect(START, e.x, e.y) ? "start"
        : inRect(ROW, e.x, e.y) ? "row" : null;
      if (!area) return;
      this.gesture = {
        area, x: e.x, y: e.y, offset: this.offset, hit: hitSlot(this.offset, e.x, e.y),
        moved: false, lastX: e.x, lastTime: time, velocity: 0,
      };
    }

    const g = this.gesture;
    if (!g) return;
    this.dirty = true;
    if (g.area === "strip") {
      this.offset = stripOffset(e.x);
      this.select(selectedSlot(this.offset));
    } else if (g.area === "row") {
      g.moved ||= Math.abs(e.x - g.x) >= 5 || Math.abs(e.y - g.y) >= 5;
      if (g.moved) {
        this.offset = clampOffset(g.offset + g.x - e.x);
        this.select(selectedSlot(this.offset));
      }
      if (e.x !== g.lastX) {
        g.velocity = (g.lastX - e.x) * 1000 / Math.max(8, time - g.lastTime);
        g.lastTime = time;
        g.lastX = e.x;
      }
    }

    if (e.phase !== "up") return;
    this.gesture = null;
    if (g.area === "start" && inRect(START, e.x, e.y)) {
      this.open();
    } else if (g.area === "row") {
      if (g.moved) this.select(releaseSlot(this.offset, time - g.lastTime < 90 ? g.velocity : 0));
      else if (g.hit !== null && g.hit === hitSlot(this.offset, e.x, e.y)) {
        if (g.hit === this.selection && Math.abs(this.offset - g.hit * SLOT_STEP) < 4) this.open();
        else this.select(g.hit);
      }
    }
  }

  button(b: Button, down: boolean) {
    if (!down || this.age < ANIMATION_TIME || this.launchAge !== null || this.stopAlarm() || this.gesture) return;
    if (b === "LEFT" || b === "RIGHT") {
      this.select(selectedSlot((this.selection + (b === "RIGHT" ? 1 : -1)) * SLOT_STEP));
    } else if (b === "A" || b === "START") {
      this.open();
    }
  }
}
