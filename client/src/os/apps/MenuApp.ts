import { isDSiModel, type App, type AppContext, type Button, type TouchEvent } from "../types";
import { drawText, measure } from "../../screens/font";
import { FAVORITE_COLORS, SCREEN_H, SCREEN_W } from "@dualscreen/shared";
import { CHAT_NAME } from "../../brand";
import { useStore, type ConsoleModel } from "../../store/profile";
import { system } from "../System";
import { DSiMenuApp } from "./DSiMenuApp";
import { alarmDue, monthGrid, pad2 } from "../time";
import { inRect, spatialNext, type Dir, type Rect } from "../ui/nav";
import {
  disc,
  drawTextScaled,
  gridBg,
  iconAlarm,
  iconBattery,
  iconBrightness,
  iconCard,
  iconChat,
  iconPak,
  iconSettings,
  iconWaves,
  line,
  mix,
  onColor,
  panel,
  rrectFill,
  textCenter,
} from "../ui/draw";

/**
 * DS / DS Lite system menu.
 *
 * Top screen: top bar (nickname · time · date · battery), analog clock and
 * month calendar. Bottom screen: the firmware's button layout — DS Card slot,
 * PictureChat, wireless search, legacy cartridge slot, and the small brightness /
 * settings / alarm buttons. Empty slots show the firmware's "no card" state;
 * nothing pretends to be software we do not have.
 */

type ItemId = "card" | "picturechat" | "download" | "gba" | "brightness" | "settings" | "alarm";

interface Item {
  id: ItemId;
  rect: Rect;
}

const ITEMS: Item[] = [
  { id: "card", rect: { x: 20, y: 8, w: 216, h: 44 } },
  { id: "picturechat", rect: { x: 20, y: 58, w: 104, h: 60 } },
  { id: "download", rect: { x: 132, y: 58, w: 104, h: 60 } },
  { id: "gba", rect: { x: 20, y: 124, w: 216, h: 38 } },
  { id: "brightness", rect: { x: 8, y: 167, w: 22, h: 22 } },
  { id: "settings", rect: { x: 117, y: 167, w: 22, h: 22 } },
  { id: "alarm", rect: { x: 226, y: 167, w: 22, h: 22 } },
];

const LAUNCH: Partial<Record<ItemId, string>> = {
  picturechat: "picturechat",
  download: "download",
  settings: "settings",
  alarm: "alarm",
};

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Selection persists across visits, like the firmware remembering the cursor. */
let lastSel = 1;
/** Last alarm firing (so one alarm minute only rings once). */
let lastAlarmKey: string | null = null;

const INK = "#303030";
const GREY_TEXT = "#9a9a9a";
const BORDER = "#a8a8a8";

export class MenuApp implements App {
  readonly menuStyle = "ds";
  readonly id = "menu";
  private ctx!: AppContext;
  private sel = lastSel;
  private pressed: number | null = null;
  private lastSecond = -1;
  private topDirty = true;
  private time = 0;
  private ringing = 0;
  private ringBeep = 0;
  private launching = false;

  start(ctx: AppContext) {
    this.ctx = ctx;
  }
  stop() {
    lastSel = this.sel;
    this.ringing = 0;
  }

  menuSelection() {
    const id = ITEMS[this.sel]?.id;
    return id === "card" && system.cartridge ? "game" : id;
  }

  restoreMenuSelection(id: string | undefined) {
    const index = ITEMS.findIndex((item) => item.id === (id === "game" ? "card" : id));
    if (index >= 0) this.sel = index;
  }

  frame(dt: number) {
    this.time += dt;
    const now = system.now();
    if (now.getSeconds() !== this.lastSecond) {
      this.lastSecond = now.getSeconds();
      this.topDirty = true;
      const key = alarmDue(useStore.getState().settings.alarm, now, lastAlarmKey);
      if (key) {
        lastAlarmKey = key;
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
    const accent = FAVORITE_COLORS[useStore.getState().profile.color] ?? FAVORITE_COLORS[0];
    if (this.topDirty) {
      this.topDirty = false;
      this.renderTop(now, accent);
    }
    this.renderBottom(accent);
    return true;
  }

  // ---- top screen ---------------------------------------------------------

  private renderTop(now: Date, accent: string) {
    const top = this.ctx.screens.top;
    const t = top.ctx;
    const p = useStore.getState().profile;
    gridBg(t, SCREEN_W, SCREEN_H);

    // Top bar in the favourite colour.
    const fg = onColor(accent);
    t.fillStyle = accent;
    t.fillRect(0, 0, SCREEN_W, 15);
    t.fillStyle = mix(accent, "#000000", 0.25);
    t.fillRect(0, 15, SCREEN_W, 1);
    drawText(t, p.nickname, 4, 2, fg);
    const colon = now.getSeconds() % 2 === 0 ? ":" : " ";
    const date = `${pad2(now.getMonth() + 1)}/${pad2(now.getDate())}`;
    // Fixed columns so the blinking colon never shifts the text.
    drawText(t, pad2(now.getHours()), 150, 2, fg);
    drawText(t, colon, 150 + measure("00") + 1, 2, fg);
    drawText(t, pad2(now.getMinutes()), 150 + measure("00") + 5, 2, fg);
    drawText(t, date, 190, 2, fg);
    iconBattery(t, 234, 4, fg, 1);

    this.drawClock(t, now, 66, 103, accent);
    this.drawCalendar(t, now, accent);
  }

  private drawClock(c: CanvasRenderingContext2D, now: Date, cx: number, cy: number, accent: string) {
    disc(c, cx, cy, 55, "#b4b4b4");
    disc(c, cx, cy, 53, "#e6e6e6");
    disc(c, cx, cy, 50, "#ffffff");
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2;
      const hour = i % 5 === 0;
      const r = hour ? 44 : 46;
      const x = Math.round(cx + Math.sin(a) * r);
      const y = Math.round(cy - Math.cos(a) * r);
      c.fillStyle = hour ? "#606060" : "#c4c4c4";
      const s = i % 15 === 0 ? 3 : hour ? 2 : 1;
      c.fillRect(x - Math.floor(s / 2), y - Math.floor(s / 2), s, s);
    }
    const s = now.getSeconds();
    const m = now.getMinutes() + s / 60;
    const h = (now.getHours() % 12) + m / 60;
    const hand = (frac: number, len: number, tail: number, w: number, col: string) => {
      const a = frac * Math.PI * 2;
      line(c, cx - Math.sin(a) * tail, cy + Math.cos(a) * tail, cx + Math.sin(a) * len, cy - Math.cos(a) * len, w, col);
    };
    hand(h / 12, 26, 4, 3, "#404040");
    hand(m / 60, 39, 5, 2, "#404040");
    hand(s / 60, 44, 8, 1, accent);
    disc(c, cx, cy, 3, "#404040");
    disc(c, cx, cy, 1, accent);
  }

  private drawCalendar(c: CanvasRenderingContext2D, now: Date, accent: string) {
    const px = 134;
    const py = 20;
    panel(c, px, py, 118, 168, 4, "#ffffff", "#b4b4b4");
    const year = now.getFullYear();
    const mon = now.getMonth();
    const big = String(mon + 1);
    const bx = px + 8;
    const end = drawTextScaled(c, big, bx, py + 3, INK, 2);
    drawText(c, String(year), end + 5, py + 4, GREY_TEXT);
    drawText(c, MONTHS[mon], end + 5, py + 15, INK);

    const x0 = px + 3;
    const cw = 16;
    const dowY = py + 31;
    const DOW = ["S", "M", "T", "W", "T", "F", "S"];
    const dayCol = (i: number) => (i === 0 ? "#d83030" : i === 6 ? "#3050d8" : INK);
    DOW.forEach((d, i) => textCenter(c, d, x0 + i * cw + cw / 2, dowY, dayCol(i)));
    c.fillStyle = "#b4b4b4";
    c.fillRect(px + 3, dowY + 13, 112, 1);

    const weeks = monthGrid(year, mon);
    const gy = dowY + 15;
    const rh = 19;
    weeks.forEach((wk, r) => {
      const y = gy + r * rh;
      if (r > 0) {
        c.fillStyle = "#e6e6e6";
        c.fillRect(px + 3, y - 1, 112, 1);
      }
      wk.forEach((d, i) => {
        if (!d) return;
        const x = x0 + i * cw;
        let col = dayCol(i);
        if (d === now.getDate()) {
          rrectFill(c, x + 1, y + 1, cw - 2, rh - 3, 2, accent);
          col = onColor(accent);
        }
        textCenter(c, String(d), x + cw / 2, y + 3, col);
      });
    });
  }

  // ---- bottom screen ------------------------------------------------------

  private renderBottom(accent: string) {
    const b = this.ctx.screens.bottom.ctx;
    gridBg(b, SCREEN_W, SCREEN_H);
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 5);
    const selBorder = mix(accent, "#ffffff", 0.45 * pulse);

    ITEMS.forEach((it, i) => {
      const r = it.rect;
      const sel = i === this.sel;
      const down = this.pressed === i;
      const small = r.w < 30;
      const fill = down ? mix(accent, "#ffffff", 0.75) : "#fdfdfd";
      // Soft drop shadow, then the rounded button.
      rrectFill(b, r.x + 1, r.y + 2, r.w, r.h, small ? 4 : 6, "#dedede");
      panel(b, r.x, r.y, r.w, r.h, small ? 4 : 6, fill, sel ? selBorder : BORDER, sel ? 2 : 1);
      this.drawItem(b, it, accent);
    });

    if (this.ringing > 0) this.drawAlarmBanner(b, accent);
  }

  private drawItem(b: CanvasRenderingContext2D, it: Item, accent: string) {
    const r = it.rect;
    const cx = r.x + r.w / 2;
    switch (it.id) {
      case "card": {
        const card = system.cartridge;
        if (card) {
          iconCard(b, r.x + 12, r.y + 14, accent);
          textCenter(b, fitLabel(card.label, r.w - 48), cx + 10, r.y + 16, INK);
        } else {
          iconCard(b, r.x + 12, r.y + 14, "#b0b0b0");
          textCenter(b, "No game card inserted.", cx + 10, r.y + 16, GREY_TEXT);
        }
        break;
      }
      case "gba":
        iconPak(b, r.x + 10, r.y + 10, "#b0b0b0");
        textCenter(b, "No legacy cartridge inserted.", cx + 10, r.y + 13, GREY_TEXT);
        break;
      case "picturechat":
        iconChat(b, cx - 9, r.y + 9, accent);
        textCenter(b, CHAT_NAME, cx, r.y + 38, INK);
        break;
      case "download":
        iconWaves(b, cx - 9, r.y + 9, accent);
        textCenter(b, "Wireless Search", cx, r.y + 38, INK);
        break;
      case "brightness":
        iconBrightness(b, r.x + 3, r.y + 3, "#e0a000",
          system.displayedModel === "phat" ? (system.brightness ? 3 : -1) : system.brightness);
        break;
      case "settings":
        iconSettings(b, r.x + 3, r.y + 2, "#707070");
        break;
      case "alarm":
        iconAlarm(b, r.x + 3, r.y + 2, "#707070", useStore.getState().settings.alarm.enabled);
        break;
    }
  }

  private drawAlarmBanner(b: CanvasRenderingContext2D, accent: string) {
    const shake = Math.floor(this.time * 20) % 2 === 0 ? -1 : 1;
    panel(b, 48, 60, 160, 64, 6, "#ffffff", accent, 2);
    iconAlarm(b, 120 + shake, 68, accent, true);
    const a = useStore.getState().settings.alarm;
    textCenter(b, `Alarm  ${pad2(a.hour)}:${pad2(a.minute)}`, 128, 88, INK);
    textCenter(b, "Touch the screen to stop.", 128, 104, GREY_TEXT);
  }

  // ---- input --------------------------------------------------------------

  private stopAlarm() {
    if (this.ringing <= 0) return false;
    this.ringing = 0;
    this.ctx.sound("back");
    return true;
  }

  touch(e: TouchEvent) {
    if (e.phase === "down" && this.stopAlarm()) return;
    if (this.ringing > 0) return;
    const idx = ITEMS.findIndex((it) => inRect(it.rect, e.x, e.y));
    if (e.phase === "down") {
      this.pressed = idx >= 0 ? idx : null;
      if (idx >= 0) {
        this.sel = idx;
        this.ctx.sound("tap");
      }
    } else if (e.phase === "move") {
      if (this.pressed !== null && idx !== this.pressed) this.pressed = null;
    } else {
      if (this.pressed !== null && idx === this.pressed) this.activate(idx);
      this.pressed = null;
    }
  }

  button(b: Button, down: boolean) {
    if (!down) return;
    if (this.stopAlarm()) return;
    if (b === "UP" || b === "DOWN" || b === "LEFT" || b === "RIGHT") {
      const next = spatialNext(
        ITEMS.map((i) => i.rect),
        this.sel,
        b as Dir,
      );
      if (next !== this.sel) {
        this.sel = next;
        this.ctx.sound("tap");
      }
    } else if (b === "A") this.activate(this.sel);
  }

  private activate(i: number) {
    if (this.launching) return;
    const it = ITEMS[i];
    if (it.id === "brightness") {
      system.cycleBrightness();
      this.ctx.sound("brightness");
      return;
    }
    const target = it.id === "card" ? (system.cartridge && system.hasApp("game") ? "game" : undefined) : LAUNCH[it.id];
    if (!target) return; // empty slot: the firmware simply does nothing
    this.launching = true;
    lastSel = i;
    this.ctx.sound("select");
    this.ctx.transition(target, { color: "#fff" });
  }
}

/** Resolve the current model on each launch of the shared menu route. */
export function createSystemMenu(model: ConsoleModel = useStore.getState().hardware.model): App {
  return isDSiModel(model) ? new DSiMenuApp() : new MenuApp();
}

/** Truncate a card label with an ellipsis so it fits `max` pixels. */
function fitLabel(label: string, max: number) {
  if (measure(label) <= max) return label;
  let t = label;
  while (t.length > 1 && measure(t + "…") > max) t = t.slice(0, -1);
  return t + "…";
}
