import { FAVORITE_COLORS, NICKNAME_MAX, PROFILE_MESSAGE_MAX, SCREEN_H, SCREEN_W, sanitizeNickname, sanitizeProfileMessage } from "@dualscreen/shared";
import { isDSiModel, type App, type AppContext, type Button, type TouchEvent } from "../types";
import { drawText, measure } from "../../screens/font";
import { useStore, type ConsoleModel, type Profile } from "../../store/profile";
import { system } from "../System";
import { DSI_BLUE, dsiHeader, dsiSilver } from "../ui/dsiDraw";
import { daysInMonth, monthGrid, pad2, withDate, withTime, wrap } from "../time";
import { inRect, spatialNext, type Dir, type Rect } from "../ui/nav";
import { Osk, type OskKey } from "../ui/keyboard";
import {
  arrowDown,
  arrowLeft,
  arrowRight,
  arrowUp,
  drawBold,
  drawTextScaled,
  gridBg,
  iconAlarm,
  iconBrightness,
  iconClock,
  iconUser,
  mix,
  onColor,
  panel,
  rrectFill,
  textCenter,
  wrapText,
} from "../ui/draw";

/**
 * System Settings, after the DS / DS Lite firmware structure:
 *
 *   Settings ─┬─ User  ─┬─ User Name   (on-screen keyboard, 10 chars)
 *             │         ├─ Birthday    (month / day)
 *             │         ├─ Favorite Color (4×4 grid)
 *             │         └─ Message     (on-screen keyboard, 26 chars)
 *             └─ Clock ─┬─ Alarm
 *                       ├─ Date        (calendar)
 *                       └─ Time        (hour / minute)
 *
 * Every editor works on a draft: Cancel (B) discards, OK (A) saves. The same
 * app also runs the first-boot setup flow (colour → birthday → name →
 * message) and the menu's alarm button (straight into the alarm editor).
 * Options / Touch Screen / Language are omitted: nothing meaningful to set.
 */
export type SettingsMode = "settings" | "setup" | "alarm";
export type SetupProfile = Omit<Profile, "configured">;

type Page = "root" | "user" | "clock" | "name" | "message" | "color" | "birthday" | "date" | "time" | "alarm" | "brightness";

const DSI_ROOT_PAGES = ["user", "date", "time", "alarm", "brightness"] as const;

const SETUP_STEPS: Page[] = ["color", "birthday", "name", "message"];

const TITLES: Record<Page, string> = {
  root: "Settings",
  user: "User",
  clock: "Clock",
  name: "User Name",
  message: "Message",
  color: "Favorite Color",
  birthday: "Birthday",
  date: "Date",
  time: "Time",
  alarm: "Alarm",
  brightness: "Brightness",
};

const HELP: Record<Page, string> = {
  root: "Change your user information or set the clock.",
  user: "Enter your user information.",
  clock: "Set the alarm, the date and the time.",
  name: "Enter your nickname. It is shown to other people in chat rooms.",
  message: "Enter a short personal message.",
  color: "Choose your favorite color. It is used throughout the menus.",
  birthday: "Enter your birthday.",
  date: "Set today's date.",
  time: "Set the current time.",
  brightness: "Adjust the brightness of both screens.",
  alarm: "Set the alarm time and turn it on or off. The alarm sounds while the menu is open.",
};

const SETUP_HELP: Partial<Record<Page, string>> = {
  color: "Welcome! Please choose your favorite color.",
  birthday: "Please enter your birthday.",
  name: "Please enter your nickname.",
  message: "Enter a personal message, if you like. You can leave it blank.",
};

export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const INK = "#303030";
const GREY = "#8a8a8a";
const BORDER = "#a8a8a8";

interface Btn {
  rect: Rect;
  act(): void;
  draw(c: CanvasRenderingContext2D, focused: boolean, pressed: boolean): void;
  /** Reachable with the D-pad (spinner pages drive fields instead). */
  nav?: boolean;
}

interface Field {
  label: string;
  cx: number;
  get(): number;
  step(delta: number): void;
  fmt(v: number): string;
}

const LEFT_BTN: Rect = { x: 6, y: 166, w: 70, h: 22 };
const RIGHT_BTN: Rect = { x: 180, y: 166, w: 70, h: 22 };

export class SettingsApp implements App {
  readonly id: string;
  private ctx!: AppContext;
  private page: Page;
  private focus = 0;
  private field = 0;
  private pressed: Btn | null = null;
  private pressedKey: OskKey | null = null;
  private buttons: Btn[] = [];
  private time = 0;
  private osk = new Osk(32, 66);
  private leaving = false;
  private dsi = false;

  // Drafts (committed on OK).
  private dName = "";
  private dMessage = "";
  private dColor = 0;
  private dMonth = 1;
  private dDay = 1;
  private dYear = 2000;
  private dMon0 = 0;
  private dDate = 1;
  private dHour = 0;
  private dMinute = 0;
  private dAlarmOn = false;

  constructor(private mode: SettingsMode = "settings", model = useStore.getState().hardware.model) {
    this.setModel(model);
    this.id = mode === "settings" ? "settings" : mode;
    this.page = mode === "setup" ? SETUP_STEPS[0] : mode === "alarm" ? "alarm" : "root";
  }

  setModel(model: ConsoleModel) {
    this.dsi = isDSiModel(model);
    if (!this.dsi && this.page === "brightness") this.enter("root");
  }

  brightnessChanged(level: number) {
    if (this.page === "brightness") this.focus = level;
  }

  start(ctx: AppContext) {
    this.ctx = ctx;
    this.enter(this.page);
  }
  stop() {}

  setupProfile(): SetupProfile {
    const p = useStore.getState().profile;
    return {
      color: this.page === "color" ? this.dColor : p.color,
      birthMonth: this.page === "birthday" ? this.dMonth : p.birthMonth,
      birthDay: this.page === "birthday" ? this.dDay : p.birthDay,
      nickname: this.page === "name" ? this.dName : this.page === "message" ? p.nickname : "",
      message: this.page === "message" ? this.dMessage : p.message,
    };
  }

  completeSetup(values: SetupProfile) {
    if (this.mode !== "setup" || this.leaving || system.activeApp !== this || !system.awake || system.shuttingDownNow || system.transitioning) return "wait";
    const nickname = sanitizeNickname(values.nickname);
    if (nickname === null) return "nickname";
    const message = sanitizeProfileMessage(values.message);
    if (message === null) return "message";
    this.finishSetup({ ...values, nickname, message });
    this.ctx.sound("select");
  }

  private finishSetup(values?: SetupProfile) {
    useStore.getState().setProfile({ ...values, configured: true });
    this.exitTo("menu");
  }

  // ---- navigation ---------------------------------------------------------

  private enter(page: Page, focus = 0) {
    this.page = page;
    this.focus = focus;
    this.field = 0;
    this.pressed = null;
    this.pressedKey = null;
    this.osk.shift = false;
    this.osk.caps = false;
    const p = useStore.getState().profile;
    const s = useStore.getState().settings;
    const now = system.now();
    switch (page) {
      case "name":
        this.dName = this.mode === "setup" && !p.configured ? "" : p.nickname;
        break;
      case "message":
        this.dMessage = p.message;
        break;
      case "color":
        this.dColor = p.color;
        this.focus = p.color;
        break;
      case "birthday":
        this.dMonth = p.birthMonth;
        this.dDay = p.birthDay;
        break;
      case "date":
        this.dYear = now.getFullYear();
        this.dMon0 = now.getMonth();
        this.dDate = now.getDate();
        break;
      case "time":
        this.dHour = now.getHours();
        this.dMinute = now.getMinutes();
        break;
      case "brightness":
        this.focus = system.brightness;
        break;
      case "alarm":
        this.dHour = s.alarm.hour;
        this.dMinute = s.alarm.minute;
        this.dAlarmOn = s.alarm.enabled;
        break;
    }
    // Rebuild now so input arriving before the next frame targets this page.
    this.buttons = this.build(this.accent());
  }

  private exitTo(appId: string) {
    if (this.leaving) return;
    this.leaving = true;
    this.ctx.transition(appId, { color: "#fff" });
  }

  private returnToParent() {
    const dsiRootIndex = DSI_ROOT_PAGES.findIndex((page) => page === this.page);
    if (this.dsi && dsiRootIndex >= 0) return this.enter("root", dsiRootIndex);
    if (["name", "birthday", "color", "message"].includes(this.page)) {
      this.enter("user", ["name", "birthday", "color", "message"].indexOf(this.page));
    } else {
      this.enter("clock", ["alarm", "date", "time"].indexOf(this.page));
    }
  }

  /** Back / Cancel. */
  private back() {
    this.ctx.sound("back");
    if (this.mode === "alarm") return this.exitTo("menu");
    if (this.mode === "setup") {
      const i = SETUP_STEPS.indexOf(this.page);
      if (i > 0) this.enter(SETUP_STEPS[i - 1]);
      return;
    }
    switch (this.page) {
      case "root":
        return this.exitTo("menu");
      case "user":
        return this.enter("root", 0);
      case "clock":
        return this.enter("root", 1);
      default:
        return this.returnToParent();
    }
  }

  /** OK: validate + commit the draft, then go up a level / to the next setup step. */
  private ok() {
    const store = useStore.getState();
    switch (this.page) {
      case "name": {
        // Same rule the server applies to hello, so a saved name can always join a room.
        const n = sanitizeNickname(this.dName);
        if (n === null) return this.ctx.sound("error");
        store.setProfile({ nickname: n });
        break;
      }
      case "message": {
        const message = sanitizeProfileMessage(this.dMessage);
        if (message === null) return this.ctx.sound("error");
        store.setProfile({ message });
        break;
      }
      case "color":
        store.setProfile({ color: this.dColor });
        break;
      case "birthday":
        store.setProfile({ birthMonth: this.dMonth, birthDay: this.dDay });
        break;
      case "date":
        system.setClock(withDate(system.now(), this.dYear, this.dMon0, this.dDate));
        break;
      case "time":
        system.setClock(withTime(system.now(), this.dHour, this.dMinute));
        break;
      case "brightness":
        system.setBrightness(this.focus);
        break;
      case "alarm":
        store.setSettings({ alarm: { enabled: this.dAlarmOn, hour: this.dHour, minute: this.dMinute } });
        break;
      default:
        return;
    }
    this.ctx.sound("select");
    if (this.mode === "alarm") return this.exitTo("menu");
    if (this.mode === "setup") {
      const i = SETUP_STEPS.indexOf(this.page);
      if (i < SETUP_STEPS.length - 1) return this.enter(SETUP_STEPS[i + 1]);
      return this.finishSetup();
    }
    this.returnToParent();
  }

  // ---- text input ---------------------------------------------------------

  wantsText() {
    return this.page === "name" || this.page === "message";
  }

  text(ch: string) {
    if (!this.wantsText()) return;
    if (ch === "\n") return this.ok();
    const max = this.page === "name" ? NICKNAME_MAX : PROFILE_MESSAGE_MAX;
    const cur = this.page === "name" ? this.dName : this.dMessage;
    let next = cur;
    if (ch === "\b") {
      if (!cur) return this.ctx.sound("error");
      next = Array.from(cur).slice(0, -1).join("");
    } else if (Array.from(cur).length >= max) return this.ctx.sound("error");
    else next = cur + ch;
    if (this.page === "name") this.dName = next;
    else this.dMessage = next;
    this.ctx.sound("key");
  }

  // ---- spinner fields -----------------------------------------------------

  private fields(): Field[] {
    switch (this.page) {
      case "birthday":
        return [
          {
            label: "Month",
            cx: 88,
            get: () => this.dMonth,
            step: (d) => {
              this.dMonth = wrap(this.dMonth + d, 1, 12);
              this.dDay = Math.min(this.dDay, daysInMonth(2000, this.dMonth - 1));
            },
            fmt: (v) => String(v),
          },
          {
            label: "Day",
            cx: 168,
            get: () => this.dDay,
            step: (d) => (this.dDay = wrap(this.dDay + d, 1, daysInMonth(2000, this.dMonth - 1))),
            fmt: (v) => String(v),
          },
        ];
      case "time":
      case "alarm":
        return [
          { label: "Hour", cx: 88, get: () => this.dHour, step: (d) => (this.dHour = wrap(this.dHour + d, 0, 23)), fmt: pad2 },
          {
            label: "Minute",
            cx: 168,
            get: () => this.dMinute,
            step: (d) => (this.dMinute = wrap(this.dMinute + d, 0, 59)),
            fmt: pad2,
          },
        ];
      default:
        return [];
    }
  }

  // ---- frame / render -----------------------------------------------------

  private accent() {
    const idx = this.page === "color" ? this.dColor : useStore.getState().profile.color;
    return this.dsi && this.page !== "color" ? DSI_BLUE : FAVORITE_COLORS[idx] ?? FAVORITE_COLORS[0];
  }

  frame(dt: number) {
    this.time += dt;
    const accent = this.accent();
    this.buttons = this.build(accent);
    this.renderTop(accent);
    this.renderBottom(accent);
    return true;
  }

  private renderTop(accent: string) {
    const t = this.ctx.screens.top.ctx;
    const setup = this.mode === "setup";
    const rootTitle = this.dsi ? "System Settings" : "Settings";
    const userTitle = this.dsi ? "Profile" : "User";
    const title = setup ? "Initial Setup" : this.page === "root" ? rootTitle : this.page === "user" ? userTitle : TITLES[this.page];
    const fg = this.dsi ? "#ffffff" : onColor(accent);
    if (this.dsi) {
      gridBg(t, SCREEN_W, SCREEN_H, "#f0f4f8", "#e8eef3", 8, 21);
      dsiHeader(t, title);
    } else {
      gridBg(t, SCREEN_W, SCREEN_H);
      t.fillStyle = accent;
      t.fillRect(0, 0, SCREEN_W, 18);
      t.fillStyle = mix(accent, "#000000", 0.25);
      t.fillRect(0, 18, SCREEN_W, 1);
      drawBold(t, title, 6, 3, fg);
    }
    if (setup) {
      const n = `${SETUP_STEPS.indexOf(this.page) + 1} / ${SETUP_STEPS.length}`;
      drawText(t, n, SCREEN_W - 6 - measure(n), 3, fg);
    } else if (this.page !== "root" && this.mode === "settings") {
      const systemPage = ["user", "clock"].includes(this.page) || (this.dsi && DSI_ROOT_PAGES.some((page) => page === this.page));
      const crumb = systemPage ? rootTitle : ["alarm", "date", "time"].includes(this.page) ? "Clock" : userTitle;
      drawText(t, crumb, SCREEN_W - 6 - measure(crumb), 3, mix(fg, accent, 0.3));
    }

    // Help text: for menu pages, describe the focused entry (like the firmware).
    let help = setup ? SETUP_HELP[this.page] ?? HELP[this.page] : HELP[this.page];
    const focusedRootPage = (this.dsi ? DSI_ROOT_PAGES : ["user", "clock"] as const)[this.focus];
    if (this.page === "root") help = HELP[focusedRootPage ?? "root"];
    if (this.page === "user") help = HELP[(["name", "birthday", "color", "message"] as Page[])[this.focus] ?? "user"];
    if (this.page === "clock") help = HELP[(["alarm", "date", "time"] as Page[])[this.focus] ?? "clock"];
    panel(t, 8, 26, 240, 46, 4, "#ffffff", "#b4b4b4");
    wrapText(help, 226)
      .slice(0, 3)
      .forEach((l, i) => drawText(t, l, 15, 30 + i * 13, INK));

    // Summary card: the profile, or the console clock.
    panel(t, 8, 80, 240, 104, 4, "#ffffff", "#b4b4b4");
    const summaryPage = this.page === "root" ? focusedRootPage : this.page;
    if (summaryPage === "brightness") {
      const level = this.page === "brightness" ? this.focus : system.brightness;
      textCenter(t, `Brightness  ${level + 1} / ${system.brightnessLevels}`, 128, 117, INK);
    } else if (summaryPage && ["clock", "date", "time", "alarm"].includes(summaryPage)) {
      this.drawClockCard(t, accent);
    } else {
      this.drawProfileCard(t, this.dsi && this.page !== "color" ? FAVORITE_COLORS[useStore.getState().profile.color] ?? FAVORITE_COLORS[0] : accent);
    }
  }

  private drawProfileCard(t: CanvasRenderingContext2D, accent: string) {
    const p = useStore.getState().profile;
    const name = this.page === "name" ? this.dName : p.nickname;
    const msg = this.page === "message" ? this.dMessage : p.message;
    const bm = this.page === "birthday" ? this.dMonth : p.birthMonth;
    const bd = this.page === "birthday" ? this.dDay : p.birthDay;
    rrectFill(t, 16, 88, 6, 88, 2, accent);
    const row = (y: number, label: string, value: string) => {
      drawText(t, label, 30, y, GREY);
      drawText(t, value, 110, y, INK);
    };
    row(92, "User Name", name || "-");
    row(114, "Birthday", `${MONTHS[bm - 1]} ${bd}`);
    drawText(t, "Favorite Color", 30, 136, GREY);
    panel(t, 110, 134, 30, 14, 2, accent, "#606060");
    drawText(t, "Message", 30, 158, GREY);
    drawText(t, msg || "-", 110, 158, INK);
  }

  private drawClockCard(t: CanvasRenderingContext2D, accent: string) {
    const now = system.now();
    const a = useStore.getState().settings.alarm;
    rrectFill(t, 16, 88, 6, 88, 2, accent);
    const date = `${MONTHS[now.getMonth()]} ${now.getDate()}, ${now.getFullYear()}`;
    drawText(t, "Date", 30, 92, GREY);
    drawText(t, date, 110, 92, INK);
    drawText(t, "Time", 30, 116, GREY);
    drawTextScaled(t, `${pad2(now.getHours())}:${pad2(now.getMinutes())}`, 110, 110, INK, 2);
    drawText(t, `:${pad2(now.getSeconds())}`, 110 + measure("00:00") * 2 + 2, 122, GREY);
    drawText(t, "Alarm", 30, 150, GREY);
    drawText(t, `${pad2(a.hour)}:${pad2(a.minute)}   ${a.enabled ? "ON" : "OFF"}`, 110, 150, a.enabled ? INK : GREY);
  }

  private renderBottom(accent: string) {
    const b = this.ctx.screens.bottom.ctx;
    if (this.dsi) {
      dsiSilver(b, 0, 0, SCREEN_W, SCREEN_H);
      dsiSilver(b, 0, 162, SCREEN_W, 30);
      b.fillStyle = "#aebdc9";
      b.fillRect(0, 162, SCREEN_W, 1);
    } else {
      gridBg(b, SCREEN_W, SCREEN_H);
    }
    this.buttons.forEach((btn, i) => btn.draw(b, btn.nav !== false && i === this.focus, btn === this.pressed));
    if (this.page === "name" || this.page === "message") this.drawTextPage(b, accent);
    if (this.fields().length) this.drawFields(b, accent);
    if (this.page === "date") this.drawDateHeader(b);
  }

  // ---- widgets ------------------------------------------------------------

  private pulse(accent: string) {
    return mix(accent, "#ffffff", 0.45 * (0.5 + 0.5 * Math.sin(this.time * 5)));
  }

  private barButton(rect: Rect, label: string, act: () => void, accent: string): Btn {
    return {
      rect,
      act,
      nav: false,
      draw: (c, _f, pressed) => {
        rrectFill(c, rect.x + 1, rect.y + 2, rect.w, rect.h, 5, "#d8d8d8");
        if (this.dsi) {
          const primary = rect === RIGHT_BTN;
          const fill = primary ? DSI_BLUE : "#f5f8fb";
          panel(c, rect.x, rect.y, rect.w, rect.h, 7, pressed ? mix(fill, "#a3b4c4", 0.4) : fill, "#899cae");
          textCenter(c, label, rect.x + rect.w / 2, rect.y + 5, primary ? "#ffffff" : INK);
          return;
        }
        panel(c, rect.x, rect.y, rect.w, rect.h, 5, pressed ? mix(accent, "#ffffff", 0.6) : "#fdfdfd", BORDER);
        textCenter(c, label, rect.x + rect.w / 2, rect.y + 5, INK);
      },
    };
  }

  private bar(accent: string): Btn[] {
    const out: Btn[] = [];
    const editor = !["root", "user", "clock"].includes(this.page);
    const setupFirst = this.mode === "setup" && SETUP_STEPS.indexOf(this.page) === 0;
    if (!setupFirst) out.push(this.barButton(LEFT_BTN, editor && this.mode !== "setup" ? "Cancel" : "Back", () => this.back(), accent));
    if (editor) out.push(this.barButton(RIGHT_BTN, "OK", () => this.ok(), accent));
    return out;
  }

  private tile(rect: Rect, label: string, icon: (c: CanvasRenderingContext2D, x: number, y: number) => void, act: () => void, accent: string, value?: string): Btn {
    return {
      rect,
      act,
      draw: (c, focused, pressed) => {
        if (this.dsi) {
          const fill = pressed ? "#bdd5e9" : focused ? "#dcebf6" : "#f7fafc";
          panel(c, rect.x, rect.y, rect.w, rect.h, 6, fill, focused ? DSI_BLUE : "#a5b5c4", focused ? 2 : 1);
          const cy = rect.y + Math.floor((rect.h - 12) / 2);
          icon(c, rect.x + 9, rect.y + Math.floor((rect.h - 18) / 2));
          drawText(c, label, rect.x + 35, cy, INK);
          if (value) drawText(c, value, rect.x + rect.w - 18 - measure(value), cy, "#526779");
          arrowRight(c, rect.x + rect.w - 11, rect.y + Math.floor(rect.h / 2), "#59778f", 4);
          return;
        }
        rrectFill(c, rect.x + 1, rect.y + 2, rect.w, rect.h, 6, "#d8d8d8");
        panel(c, rect.x, rect.y, rect.w, rect.h, 6, pressed ? mix(accent, "#ffffff", 0.7) : "#fdfdfd", focused ? this.pulse(accent) : BORDER, focused ? 2 : 1);
        if (rect.h > 50) {
          icon(c, rect.x + rect.w / 2 - 9, rect.y + 14);
          textCenter(c, label, rect.x + rect.w / 2, rect.y + rect.h - 22, INK);
        } else {
          icon(c, rect.x + 8, rect.y + Math.floor((rect.h - 18) / 2));
          drawText(c, label, rect.x + 32, rect.y + Math.floor((rect.h - 12) / 2), INK);
          if (value) drawText(c, value, rect.x + rect.w - 10 - measure(value), rect.y + Math.floor((rect.h - 12) / 2), GREY);
        }
      },
    };
  }

  private build(accent: string): Btn[] {
    const p = useStore.getState().profile;
    const s = useStore.getState().settings;
    const out: Btn[] = [];
    const go = (pg: Page) => () => {
      this.ctx.sound("select");
      this.enter(pg);
    };
    const ic = (f: typeof iconUser) => (c: CanvasRenderingContext2D, x: number, y: number) => f(c, x, y, accent);
    const swatchIcon = (c: CanvasRenderingContext2D, x: number, y: number) => panel(c, x + 1, y + 2, 16, 14, 2, accent, "#606060");
    const textIcon = (ch: string) => (c: CanvasRenderingContext2D, x: number, y: number) => {
      panel(c, x, y + 1, 18, 16, 3, "#ffffff", accent);
      textCenter(c, ch, x + 9, y + 3, accent);
    };
    switch (this.page) {
      case "root":
        if (this.dsi) {
          const icons = [
            ic(iconUser), textIcon("D"), ic(iconClock),
            (c: CanvasRenderingContext2D, x: number, y: number) => iconAlarm(c, x, y, accent, s.alarm.enabled),
            (c: CanvasRenderingContext2D, x: number, y: number) => iconBrightness(c, x, y, accent, system.brightness),
          ];
          DSI_ROOT_PAGES.forEach((pg, i) => {
            const rect = { x: 15, y: 8 + i * 30, w: 226, h: 26 };
            out.push(this.tile(rect, pg === "user" ? "Profile" : TITLES[pg], icons[i], go(pg), accent));
          });
          break;
        }
        out.push(this.tile({ x: 24, y: 40, w: 100, h: 84 }, "User", ic(iconUser), go("user"), accent));
        out.push(this.tile({ x: 132, y: 40, w: 100, h: 84 }, "Clock", ic(iconClock), go("clock"), accent));
        break;
      case "user": {
        const rows: [string, Page, (c: CanvasRenderingContext2D, x: number, y: number) => void, string][] = [
          ["User Name", "name", textIcon("A"), p.nickname],
          ["Birthday", "birthday", textIcon("B"), `${p.birthMonth}/${p.birthDay}`],
          ["Favorite Color", "color", swatchIcon, ""],
          ["Message", "message", textIcon("M"), p.message.length > 10 ? Array.from(p.message).slice(0, 9).join("") + "…" : p.message],
        ];
        rows.forEach(([label, pg, icon, value], i) => out.push(this.tile({ x: 16, y: 10 + i * 38, w: 224, h: 32 }, label, icon, go(pg), accent, value)));
        break;
      }
      case "clock": {
        const rows: [string, Page, (c: CanvasRenderingContext2D, x: number, y: number) => void, string][] = [
          ["Alarm", "alarm", (c, x, y) => iconAlarm(c, x, y, accent, s.alarm.enabled), s.alarm.enabled ? `${pad2(s.alarm.hour)}:${pad2(s.alarm.minute)}` : "OFF"],
          ["Date", "date", textIcon("D"), ""],
          ["Time", "time", ic(iconClock), ""],
        ];
        rows.forEach(([label, pg, icon, value], i) => out.push(this.tile({ x: 16, y: 16 + i * 46, w: 224, h: 38 }, label, icon, go(pg), accent, value)));
        break;
      }
      case "brightness":
        for (let level = 0; level < system.brightnessLevels; level++) {
          const rect = { x: 24, y: 8 + level * 31, w: 208, h: 27 };
          out.push(this.tile(rect, `Level ${level + 1}`, (c, x, y) => iconBrightness(c, x, y, accent, level), () => {
            this.focus = level;
          }, accent));
        }
        break;
      case "color":
        FAVORITE_COLORS.forEach((col, i) => {
          const rect = { x: 39 + (i % 4) * 46, y: 14 + Math.floor(i / 4) * 36, w: 40, h: 30 };
          out.push({
            rect,
            act: () => {
              this.dColor = i;
              this.focus = i;
              this.ctx.sound("tap");
            },
            draw: (c) => {
              const on = i === this.dColor;
              if (on) rrectFill(c, rect.x - 3, rect.y - 3, rect.w + 6, rect.h + 6, 4, this.pulse("#303030"));
              panel(c, rect.x, rect.y, rect.w, rect.h, 3, col, on ? "#ffffff" : "#707070", on ? 2 : 1);
            },
          });
        });
        break;
      case "birthday":
      case "time":
      case "alarm":
        this.fields().forEach((f, i) => {
          for (const dir of [1, -1]) {
            const rect = { x: f.cx - 22, y: dir > 0 ? 34 : 98, w: 44, h: 20 };
            out.push({
              rect,
              nav: false,
              act: () => {
                this.field = i;
                f.step(dir);
                this.ctx.sound("tap");
              },
              draw: (c, _fo, pressed) => {
                panel(c, rect.x, rect.y, rect.w, rect.h, 4, pressed ? mix(accent, "#ffffff", 0.5) : "#fdfdfd", BORDER);
                (dir > 0 ? arrowUp : arrowDown)(c, rect.x + 22, rect.y + 7, pressed ? "#ffffff" : accent, 6);
              },
            });
          }
          // Tapping the value box focuses that field.
          out.push({
            rect: { x: f.cx - 22, y: 56, w: 44, h: 40 },
            nav: false,
            act: () => (this.field = i),
            draw: () => {},
          });
        });
        if (this.page === "alarm") {
          const rect = { x: 98, y: 138, w: 60, h: 22 };
          out.push({
            rect,
            nav: false,
            act: () => {
              this.field = 2;
              this.dAlarmOn = !this.dAlarmOn;
              this.ctx.sound("tap");
            },
            draw: (c) => {
              const on = this.dAlarmOn;
              panel(c, rect.x, rect.y, rect.w, rect.h, 5, on ? accent : "#e4e4e4", this.field === 2 ? this.pulse(accent) : BORDER, this.field === 2 ? 2 : 1);
              textCenter(c, on ? "ON" : "OFF", rect.x + rect.w / 2, rect.y + 5, on ? onColor(accent) : GREY);
            },
          });
        }
        break;
      case "date": {
        const weeks = monthGrid(this.dYear, this.dMon0);
        const arrows: [Rect, number][] = [
          [{ x: 34, y: 8, w: 28, h: 20 }, -1],
          [{ x: 194, y: 8, w: 28, h: 20 }, 1],
        ];
        for (const [rect, d] of arrows)
          out.push({
            rect,
            nav: false,
            act: () => {
              this.shiftMonth(d);
              this.ctx.sound("tap");
            },
            draw: (c, _f, pressed) => {
              panel(c, rect.x, rect.y, rect.w, rect.h, 4, pressed ? mix(accent, "#ffffff", 0.5) : "#fdfdfd", BORDER);
              (d < 0 ? arrowLeft : arrowRight)(c, rect.x + 11, rect.y + 10, accent, 6);
            },
          });
        weeks.forEach((wk, r) =>
          wk.forEach((day, col) => {
            if (!day) return;
            const rect = { x: 51 + col * 22, y: 46 + r * 19, w: 21, h: 18 };
            out.push({
              rect,
              nav: false,
              act: () => {
                this.dDate = day;
                this.ctx.sound("tap");
              },
              draw: (c) => {
                const on = day === this.dDate;
                if (on) rrectFill(c, rect.x, rect.y, rect.w, rect.h, 3, accent);
                const tc = on ? onColor(accent) : col === 0 ? "#d83030" : col === 6 ? "#3050d8" : INK;
                textCenter(c, String(day), rect.x + rect.w / 2, rect.y + 3, tc);
              },
            });
          }),
        );
        break;
      }
    }
    out.push(...this.bar(accent));
    return out;
  }

  private shiftMonth(d: number) {
    let m = this.dMon0 + d;
    let y = this.dYear;
    if (m < 0) {
      m = 11;
      y--;
    } else if (m > 11) {
      m = 0;
      y++;
    }
    y = wrap(y, 2000, 2099); // firmware range
    this.dYear = y;
    this.dMon0 = m;
    this.dDate = Math.min(this.dDate, daysInMonth(y, m));
  }

  private drawDateHeader(b: CanvasRenderingContext2D) {
    textCenter(b, `${MONTHS[this.dMon0]} ${this.dYear}`, 128, 12, INK);
    ["S", "M", "T", "W", "T", "F", "S"].forEach((d, i) =>
      textCenter(b, d, 51 + i * 22 + 11, 32, i === 0 ? "#d83030" : i === 6 ? "#3050d8" : GREY),
    );
    b.fillStyle = "#c8c8c8";
    b.fillRect(51, 44, 154, 1);
  }

  private drawFields(b: CanvasRenderingContext2D, accent: string) {
    const fs = this.fields();
    fs.forEach((f, i) => {
      const focused = i === this.field;
      panel(b, f.cx - 22, 56, 44, 40, 4, "#ffffff", focused ? this.pulse(accent) : BORDER, focused ? 2 : 1);
      const v = f.fmt(f.get());
      drawTextScaled(b, v, f.cx - measure(v), 64, INK, 2);
      textCenter(b, f.label, f.cx, 20, GREY);
    });
    if (this.page !== "birthday") drawTextScaled(b, ":", 128 - measure(":"), 64, INK, 2);
    else textCenter(b, MONTHS[this.dMonth - 1], 128, 124, GREY);
  }

  private drawTextPage(b: CanvasRenderingContext2D, accent: string) {
    const isName = this.page === "name";
    const v = isName ? this.dName : this.dMessage;
    const max = isName ? NICKNAME_MAX : PROFILE_MESSAGE_MAX;
    panel(b, 16, 14, 224, 40, 4, "#ffffff", accent, 2);
    const tx = 24;
    const ty = isName ? 22 : 27;
    if (isName) drawTextScaled(b, v, tx, ty, INK, 2);
    else drawText(b, v, tx, ty, INK);
    const caretX = tx + measure(v) * (isName ? 2 : 1) + 1;
    if (Math.floor(this.time * 2) % 2 === 0) {
      b.fillStyle = accent;
      b.fillRect(caretX, ty, isName ? 2 : 1, isName ? 24 : 12);
    }
    const count = `${Array.from(v).length}/${max}`;
    drawText(b, count, 232 - measure(count), 40, GREY);
    this.osk.draw(b, accent, this.pressedKey);
  }

  // ---- input --------------------------------------------------------------

  touch(e: TouchEvent) {
    if (this.leaving) return;
    if (e.phase === "down") {
      if (this.wantsText()) {
        const k = this.osk.hit(e.x, e.y);
        if (k) {
          this.pressedKey = k;
          const ch = this.osk.press(k);
          if (ch) this.text(ch);
          else this.ctx.sound("tap");
          return;
        }
      }
      const i = this.buttons.findIndex((btn) => inRect(btn.rect, e.x, e.y));
      if (i < 0) return;
      const btn = this.buttons[i];
      this.pressed = btn;
      if (btn.nav !== false && this.page !== "brightness") this.focus = i;
      // Spinners / swatches / days act on touch-down, like the firmware.
      if (this.page === "color" || btn.nav === false) {
        if (btn.rect === LEFT_BTN || btn.rect === RIGHT_BTN) return;
        btn.act();
        return;
      }
      this.ctx.sound("tap");
    } else if (e.phase === "up") {
      this.pressedKey = null;
      const btn = this.pressed;
      this.pressed = null;
      if (!btn) return;
      const releasedOn = inRect(btn.rect, e.x, e.y);
      if (!releasedOn) return;
      if (btn.rect === LEFT_BTN || btn.rect === RIGHT_BTN || (btn.nav !== false && this.page !== "color")) btn.act();
    } else if (this.pressed && !inRect(this.pressed.rect, e.x, e.y)) {
      this.pressed = null;
    }
  }

  button(b: Button, down: boolean) {
    if (!down || this.leaving) return;
    if (b === "B") return this.back();
    const editor = !["root", "user", "clock"].includes(this.page);
    if (b === "A" || b === "START") {
      if (editor) return this.ok();
      const btn = this.buttons[this.focus];
      if (btn) btn.act();
      return;
    }
    if ((b === "L" || b === "R") && this.page === "date") {
      this.shiftMonth(b === "R" ? 1 : -1);
      this.ctx.sound("tap");
      return;
    }
    if (b !== "UP" && b !== "DOWN" && b !== "LEFT" && b !== "RIGHT") return;
    const fs = this.fields();
    if (fs.length) {
      const nf = fs.length + (this.page === "alarm" ? 1 : 0);
      if (b === "LEFT" || b === "RIGHT") this.field = wrap(this.field + (b === "RIGHT" ? 1 : -1), 0, nf - 1);
      else if (this.field < fs.length) fs[this.field].step(b === "UP" ? 1 : -1);
      else this.dAlarmOn = !this.dAlarmOn;
      this.ctx.sound("tap");
      return;
    }
    if (this.page === "date") {
      const delta = b === "LEFT" ? -1 : b === "RIGHT" ? 1 : b === "UP" ? -7 : 7;
      const dim = daysInMonth(this.dYear, this.dMon0);
      let d = this.dDate + delta;
      if (d < 1) {
        this.shiftMonth(-1);
        d += daysInMonth(this.dYear, this.dMon0);
      } else if (d > dim) {
        d -= dim;
        this.shiftMonth(1);
      }
      this.dDate = d;
      this.ctx.sound("tap");
      return;
    }
    if (this.wantsText()) return;
    const navs = this.buttons.map((btn) => (btn.nav === false ? { x: -9999, y: -9999, w: 0, h: 0 } : btn.rect));
    const next = spatialNext(navs, this.focus, b as Dir);
    if (next !== this.focus && this.buttons[next]?.nav !== false) {
      this.focus = next;
      if (this.page === "color") this.dColor = next;
      this.ctx.sound("tap");
    }
  }
}
