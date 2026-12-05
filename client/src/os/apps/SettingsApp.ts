import { FAVORITE_COLORS, NICKNAME_MAX, PROFILE_MESSAGE_MAX, SCREEN_H, SCREEN_W, sanitizeNickname, sanitizeProfileMessage } from "@dualscreen/shared";
import { isDSiModel, ScreenChange, type App, type AppContext, type Button, type TouchEvent } from "../types";
import { drawText, measure } from "../../screens/font";
import { screenBuffer } from "../../screens/Screen";
import { duration, motionMs, Tween } from "../../motion/tokens";
import { useStore, type ConsoleModel, type Profile } from "../../store/profile";
import { system } from "../System";
import { DSI_BLUE, dsiSilver } from "../ui/dsiDraw";
import { daysInMonth, monthGrid, MONTHS, pad2, withDate, withTime, wrap } from "../time";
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
} from "../ui/draw";
import { currentFirmwareDraw, firmwareDraw } from "../ui/loadFirmwareDraw";
import type { SettingsSummary } from "../ui/firmwareDraw";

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

export { MONTHS };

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
const FOOTER_Y = 162;
const isFooter = (btn: Btn) => btn.rect === LEFT_BTN || btn.rect === RIGHT_BTN;

const LCDS = ["top", "bottom"] as const;
type PagePixels = Record<typeof LCDS[number], CanvasRenderingContext2D>;
const pagePixels = (): PagePixels => ({ top: screenBuffer(), bottom: screenBuffer() });

interface PageSlide {
  fromPage?: Page;
  direction: -1 | 1;
  progress: Tween;
}

export class SettingsApp implements App {
  readonly id: string;
  #ctx!: AppContext;
  private page: Page;
  #focus = 0;
  #field = 0;
  #pressed: number | null = null;
  #pressedKey: OskKey | null = null;
  #buttons: Btn[] = [];
  #time = 0;
  #osk = new Osk(32, 66);
  #leaving = false;
  #dsi = false;
  #dirty = true;
  #unsubscribe?: () => void;
  #slide?: PageSlide;
  #fromPixels?: PagePixels;
  #toPixels?: PagePixels;
  #renderedOffset = 0;
  #lastSecond = -1;
  #caretVisible = true;

  // Drafts (committed on OK).
  #dName = "";
  #dMessage = "";
  #dColor = 0;
  #dMonth = 1;
  #dDay = 1;
  #dYear = 2000;
  #dMon0 = 0;
  #dDate = 1;
  #dHour = 0;
  #dMinute = 0;
  #dAlarmOn = false;

  constructor(private mode: SettingsMode = "settings", model = useStore.getState().hardware.model) {
    this.setModel(model);
    this.id = mode === "settings" ? "settings" : mode;
    this.page = mode === "setup" ? SETUP_STEPS[0] : mode === "alarm" ? "alarm" : "root";
  }

  setModel(model: ConsoleModel) {
    this.#dsi = isDSiModel(model);
    this.#slide = undefined;
    this.#renderedOffset = 0;
    this.#dirty = true;
    this.cancelTouch();
    if (!this.#dsi && this.page === "brightness") this.#enter("root");
  }

  brightnessChanged(level: number) {
    if (this.page !== "brightness") return;
    this.#focus = level;
    this.#dirty = true;
  }

  start(ctx: AppContext) {
    this.#ctx = ctx;
    this.#enter(this.page);
    firmwareDraw(() => { this.#dirty = true; });
    this.#unsubscribe = useStore.subscribe((state, previous) => {
      if (state.profile !== previous.profile || state.settings !== previous.settings) this.#dirty = true;
    });
  }
  stop() {
    this.#unsubscribe?.();
  }

  transitionCancelled() {
    this.#leaving = false;
  }

  setupProfile(): SetupProfile {
    const p = useStore.getState().profile;
    return {
      color: this.page === "color" ? this.#dColor : p.color,
      birthMonth: this.page === "birthday" ? this.#dMonth : p.birthMonth,
      birthDay: this.page === "birthday" ? this.#dDay : p.birthDay,
      nickname: this.page === "name" ? this.#dName : this.page === "message" ? p.nickname : "",
      message: this.page === "message" ? this.#dMessage : p.message,
    };
  }

  completeSetup(values: SetupProfile) {
    if (this.mode !== "setup" || this.#leaving || system.activeApp !== this || !system.awake || system.shuttingDownNow || system.transitioning) return "wait";
    const nickname = sanitizeNickname(values.nickname);
    if (nickname === null) return "nickname";
    const message = sanitizeProfileMessage(values.message);
    if (message === null) return "message";
    this.#finishSetup({ ...values, nickname, message });
    this.#ctx.sound("select");
  }

  #finishSetup(values?: SetupProfile) {
    useStore.getState().setProfile({ ...values, configured: true });
    this.#exitTo("menu");
  }

  // ---- navigation ---------------------------------------------------------

  #enter(page: Page, focus = 0, direction: -1 | 0 | 1 = 0) {
    if (direction && this.#lastSecond >= 0 && motionMs(duration.short)) this.#pushPage(page, direction);
    this.page = page;
    this.#dirty = true;
    this.#focus = focus;
    this.#field = 0;
    this.#pressed = null;
    this.#pressedKey = null;
    this.#osk.shift = false;
    this.#osk.caps = false;
    const p = useStore.getState().profile;
    const s = useStore.getState().settings;
    const now = system.now();
    switch (page) {
      case "name":
        this.#dName = this.mode === "setup" && !p.configured ? "" : p.nickname;
        break;
      case "message":
        this.#dMessage = p.message;
        break;
      case "color":
        this.#dColor = p.color;
        this.#focus = p.color;
        break;
      case "birthday":
        this.#dMonth = p.birthMonth;
        this.#dDay = p.birthDay;
        break;
      case "date":
        this.#dYear = now.getFullYear();
        this.#dMon0 = now.getMonth();
        this.#dDate = now.getDate();
        break;
      case "time":
        this.#dHour = now.getHours();
        this.#dMinute = now.getMinutes();
        break;
      case "brightness":
        this.#focus = system.brightness;
        break;
      case "alarm":
        this.#dHour = s.alarm.hour;
        this.#dMinute = s.alarm.minute;
        this.#dAlarmOn = s.alarm.enabled;
        break;
    }
    // Rebuild now so input arriving before the next frame targets this page.
    this.#buttons = this.#build(this.#accent());
  }

  #exitTo(appId: string) {
    if (this.#leaving) return;
    this.#leaving = true;
    this.#ctx.transition(appId);
  }

  #returnToParent() {
    const dsiRootIndex = DSI_ROOT_PAGES.findIndex((page) => page === this.page);
    if (this.#dsi && dsiRootIndex >= 0) return this.#enter("root", dsiRootIndex, -1);
    if (["name", "birthday", "color", "message"].includes(this.page)) {
      this.#enter("user", ["name", "birthday", "color", "message"].indexOf(this.page), -1);
    } else {
      this.#enter("clock", ["alarm", "date", "time"].indexOf(this.page), -1);
    }
  }

  /** Back / Cancel. */
  #back() {
    this.#ctx.sound("close");
    if (this.mode === "alarm") return this.#exitTo("menu");
    if (this.mode === "setup") {
      const i = SETUP_STEPS.indexOf(this.page);
      if (i > 0) this.#enter(SETUP_STEPS[i - 1], 0, -1);
      return;
    }
    switch (this.page) {
      case "root":
        return this.#exitTo("menu");
      case "user":
        return this.#enter("root", 0, -1);
      case "clock":
        return this.#enter("root", 1, -1);
      default:
        return this.#returnToParent();
    }
  }

  /** OK: validate + commit the draft, then go up a level / to the next setup step. */
  #ok() {
    const store = useStore.getState();
    switch (this.page) {
      case "name": {
        // Same rule the server applies to hello, so a saved name can always join a room.
        const n = sanitizeNickname(this.#dName);
        if (n === null) return this.#ctx.sound("error");
        store.setProfile({ nickname: n });
        break;
      }
      case "message": {
        const message = sanitizeProfileMessage(this.#dMessage);
        if (message === null) return this.#ctx.sound("error");
        store.setProfile({ message });
        break;
      }
      case "color":
        store.setProfile({ color: this.#dColor });
        break;
      case "birthday":
        store.setProfile({ birthMonth: this.#dMonth, birthDay: this.#dDay });
        break;
      case "date":
        system.setClock(withDate(system.now(), this.#dYear, this.#dMon0, this.#dDate));
        break;
      case "time":
        system.setClock(withTime(system.now(), this.#dHour, this.#dMinute));
        break;
      case "brightness":
        system.setBrightness(this.#focus);
        break;
      case "alarm":
        store.setSettings({ alarm: { enabled: this.#dAlarmOn, hour: this.#dHour, minute: this.#dMinute } });
        break;
      default:
        return;
    }
    this.#ctx.sound("select");
    if (this.mode === "alarm") return this.#exitTo("menu");
    if (this.mode === "setup") {
      const i = SETUP_STEPS.indexOf(this.page);
      if (i < SETUP_STEPS.length - 1) return this.#enter(SETUP_STEPS[i + 1], 0, 1);
      return this.#finishSetup();
    }
    this.#returnToParent();
  }

  // ---- text input ---------------------------------------------------------

  wantsText() {
    return this.page === "name" || this.page === "message";
  }

  text(ch: string) {
    if (!this.wantsText() || this.#leaving) return;
    if (ch === "\n") return this.#ok();
    const max = this.page === "name" ? NICKNAME_MAX : PROFILE_MESSAGE_MAX;
    const cur = this.page === "name" ? this.#dName : this.#dMessage;
    let next = cur;
    if (ch === "\b") {
      if (!cur) return this.#ctx.sound("error");
      next = Array.from(cur).slice(0, -1).join("");
    } else if (Array.from(cur).length >= max) return this.#ctx.sound("error");
    else next = cur + ch;
    if (this.page === "name") this.#dName = next;
    else this.#dMessage = next;
    this.#dirty = true;
    this.#ctx.sound("key");
  }

  // ---- spinner fields -----------------------------------------------------

  #fields(): Field[] {
    switch (this.page) {
      case "birthday":
        return [
          {
            label: "Month",
            cx: 88,
            get: () => this.#dMonth,
            step: (d) => {
              this.#dMonth = wrap(this.#dMonth + d, 1, 12);
              this.#dDay = Math.min(this.#dDay, daysInMonth(2000, this.#dMonth - 1));
            },
            fmt: (v) => String(v),
          },
          {
            label: "Day",
            cx: 168,
            get: () => this.#dDay,
            step: (d) => (this.#dDay = wrap(this.#dDay + d, 1, daysInMonth(2000, this.#dMonth - 1))),
            fmt: (v) => String(v),
          },
        ];
      case "time":
      case "alarm":
        return [
          { label: "Hour", cx: 88, get: () => this.#dHour, step: (d) => (this.#dHour = wrap(this.#dHour + d, 0, 23)), fmt: pad2 },
          {
            label: "Minute",
            cx: 168,
            get: () => this.#dMinute,
            step: (d) => (this.#dMinute = wrap(this.#dMinute + d, 0, 59)),
            fmt: pad2,
          },
        ];
      default:
        return [];
    }
  }

  // ---- frame / render -----------------------------------------------------

  #accent() {
    const idx = this.page === "color" ? this.#dColor : useStore.getState().profile.color;
    return this.#dsi && this.page !== "color" ? DSI_BLUE : FAVORITE_COLORS[idx] ?? FAVORITE_COLORS[0];
  }

  #pushPage(page: Page, direction: -1 | 1) {
    this.#fromPixels ??= pagePixels();
    this.#toPixels ??= pagePixels();
    const slide = this.#slide;
    let fromPage: Page | undefined = this.page;
    let progress = 0;
    if (!slide) {
      this.#drawPage(this.#fromPixels, this.#accent());
    } else if (slide.fromPage === page && slide.direction !== direction) {
      // On immediate Back, exchange the two layers at their current positions.
      [this.#fromPixels, this.#toPixels] = [this.#toPixels, this.#fromPixels];
      progress = 1 - slide.progress.value(this.#time);
    } else {
      // A second push starts from the visible combination of the earlier pages.
      // Canvas snapshots its source when drawing a buffer back into itself.
      this.#composePage(this.#fromPixels, slide);
      fromPage = undefined;
    }
    const movement = new Tween(duration.short, undefined, progress);
    movement.retarget(1, this.#time, Math.max(duration.instant, duration.short * (1 - progress)));
    this.#slide = { fromPage, direction, progress: movement };
  }

  #composePage(dest: PagePixels, slide: PageSlide) {
    const incoming = this.#slideOffset(slide);
    const outgoing = incoming - slide.direction * SCREEN_W;
    const seam = Math.max(incoming, outgoing);
    for (const k of LCDS) {
      const h = k === "top" ? SCREEN_H : FOOTER_Y;
      dest[k].drawImage(this.#fromPixels![k].canvas, 0, 0, SCREEN_W, h, outgoing, 0, SCREEN_W, h);
      dest[k].drawImage(this.#toPixels![k].canvas, 0, 0, SCREEN_W, h, incoming, 0, SCREEN_W, h);
      if (seam > 0 && seam < SCREEN_W) {
        dest[k].fillStyle = this.#dsi ? "#a9b5c0" : BORDER;
        dest[k].fillRect(seam, 0, 1, h);
      }
    }
    return incoming;
  }

  #slideOffset(slide: PageSlide) {
    return Math.round(slide.direction * (1 - slide.progress.value(this.#time)) * SCREEN_W);
  }

  #drawPage(dest: PagePixels, accent: string) {
    this.#renderTop(dest.top, accent);
    this.#renderBottom(dest.bottom, accent);
  }

  frame(dt: number) {
    this.#time += dt * 1000;
    const second = Math.floor(system.now().getTime() / 1000);
    const clockFocus = this.page === "root" && (this.#dsi ? this.#focus >= 1 && this.#focus <= 3 : this.#focus === 1);
    const clock = clockFocus || ["clock", "date", "time", "alarm"].includes(this.page);
    const caret = this.wantsText() && Math.floor(this.#time / duration.ceremony) % 2 === 0;
    const completed = this.#slide?.progress.done(this.#time);
    if (completed) {
      this.#slide = undefined;
      this.#renderedOffset = 0;
    }
    const dirty = this.#dirty || completed;
    const changedTop = dirty || (clock && this.#lastSecond !== second);
    const changedBottom = dirty || this.#caretVisible !== caret;
    this.#dirty = false;
    this.#lastSecond = second;
    this.#caretVisible = caret;
    const { top, bottom } = this.#ctx.screens;
    const accent = this.#accent();
    if (dirty) this.#buttons = this.#build(accent);

    if (this.#slide) {
      if (changedTop || changedBottom) this.#drawPage(this.#toPixels!, accent);
      const offset = this.#slideOffset(this.#slide);
      if (!changedTop && !changedBottom && offset === this.#renderedOffset) return false;
      this.#renderedOffset = this.#composePage({ top: top.ctx, bottom: bottom.ctx }, this.#slide);
      this.#renderFooter(bottom.ctx);
      return ScreenChange.Both;
    }

    if (changedTop) this.#renderTop(top.ctx, accent);
    if (changedBottom) {
      this.#renderBottom(bottom.ctx, accent);
      this.#renderFooter(bottom.ctx);
    }
    return (changedTop ? ScreenChange.Top : ScreenChange.None) |
      (changedBottom ? ScreenChange.Bottom : ScreenChange.None);
  }

  #renderTop(t: CanvasRenderingContext2D, accent: string) {
    const setup = this.mode === "setup";
    const rootTitle = this.#dsi ? "System Settings" : "Settings";
    const userTitle = this.#dsi ? "Profile" : "User";
    const title = setup ? "Initial Setup" : this.page === "root" ? rootTitle : this.page === "user" ? userTitle : TITLES[this.page];
    const art = currentFirmwareDraw();
    if (!art) {
      gridBg(t, SCREEN_W, SCREEN_H);
      drawBold(t, title, 6, 3, INK);
      return;
    }
    const systemPage = ["user", "clock"].includes(this.page) || (this.#dsi && DSI_ROOT_PAGES.some((page) => page === this.page));
    const detail = setup ? `${SETUP_STEPS.indexOf(this.page) + 1} / ${SETUP_STEPS.length}`
      : this.page === "root" || this.mode !== "settings" ? ""
      : systemPage ? rootTitle : ["alarm", "date", "time"].includes(this.page) ? "Clock" : userTitle;
    // Help text: for menu pages, describe the focused entry (like the firmware).
    let help = setup ? SETUP_HELP[this.page] ?? HELP[this.page] : HELP[this.page];
    const focusedRootPage = (this.#dsi ? DSI_ROOT_PAGES : ["user", "clock"] as const)[this.#focus];
    if (this.page === "root") help = HELP[focusedRootPage ?? "root"];
    if (this.page === "user") help = HELP[(["name", "birthday", "color", "message"] as Page[])[this.#focus] ?? "user"];
    if (this.page === "clock") help = HELP[(["alarm", "date", "time"] as Page[])[this.#focus] ?? "clock"];
    const summaryPage = this.page === "root" ? focusedRootPage : this.page;
    let summary: SettingsSummary;
    if (summaryPage === "brightness") {
      const level = this.page === "brightness" ? this.#focus : system.brightness;
      summary = { kind: "light", level, levels: system.brightnessLevels };
    } else if (summaryPage && ["clock", "date", "time", "alarm"].includes(summaryPage)) {
      summary = { kind: "clock", now: system.now(), alarm: useStore.getState().settings.alarm };
    } else {
      const profile = useStore.getState().profile;
      const color = this.#dsi && this.page !== "color" ? FAVORITE_COLORS[profile.color] ?? FAVORITE_COLORS[0] : accent;
      summary = {
        kind: "profile", color, profile: {
          nickname: this.page === "name" ? this.#dName : profile.nickname,
          message: this.page === "message" ? this.#dMessage : profile.message,
          birthMonth: this.page === "birthday" ? this.#dMonth : profile.birthMonth,
          birthDay: this.page === "birthday" ? this.#dDay : profile.birthDay,
        },
      };
    }
    art.drawSettingsTop(t, this.#dsi, title, detail, help, accent, summary);
  }

  #renderBottom(b: CanvasRenderingContext2D, accent: string) {
    if (this.#dsi) dsiSilver(b, 0, 0, SCREEN_W, SCREEN_H);
    else gridBg(b, SCREEN_W, SCREEN_H);
    this.#buttons.forEach((btn, i) => {
      if (!isFooter(btn)) this.#drawButton(b, btn, i);
    });
    if (this.wantsText()) this.#drawTextPage(b, accent);
    if (this.#fields().length) this.#drawFields(b, accent);
    if (this.page === "date") this.#drawDateHeader(b);
  }

  #renderFooter(b: CanvasRenderingContext2D) {
    if (this.#dsi) {
      dsiSilver(b, 0, FOOTER_Y, SCREEN_W, SCREEN_H - FOOTER_Y);
      b.fillStyle = "#aebdc9";
      b.fillRect(0, FOOTER_Y, SCREEN_W, 1);
    } else gridBg(b, SCREEN_W, SCREEN_H, "#fbfbfb", "#ececec", 8, FOOTER_Y);
    this.#buttons.forEach((btn, i) => {
      if (isFooter(btn)) this.#drawButton(b, btn, i);
    });
  }

  #drawButton(c: CanvasRenderingContext2D, btn: Btn, i: number) {
    const pressed = i === this.#pressed;
    if (pressed) {
      c.save();
      c.translate(0, 1);
    }
    btn.draw(c, btn.nav !== false && i === this.#focus, pressed);
    if (pressed) c.restore();
  }

  // ---- widgets ------------------------------------------------------------

  #barButton(rect: Rect, label: string, act: () => void, accent: string): Btn {
    const primary = this.#dsi && rect === RIGHT_BTN;
    const fill = primary ? DSI_BLUE : this.#dsi ? "#f5f8fb" : "#fdfdfd";
    const border = this.#dsi ? "#899cae" : BORDER;
    const ink = primary ? "#ffffff" : INK;
    return {
      rect,
      act,
      nav: false,
      draw: (c, _f, pressed) => {
        rrectFill(c, rect.x + 1, rect.y + 2, rect.w, rect.h, 5, "#d8d8d8");
        const down = this.#dsi ? mix(fill, "#a3b4c4", 0.4) : mix(accent, "#ffffff", 0.6);
        panel(c, rect.x, rect.y, rect.w, rect.h, this.#dsi ? 7 : 5, pressed ? down : fill, border);
        textCenter(c, label, rect.x + rect.w / 2, rect.y + 5, ink);
      },
    };
  }

  #bar(accent: string): Btn[] {
    const out: Btn[] = [];
    const editor = !["root", "user", "clock"].includes(this.page);
    const setupFirst = this.mode === "setup" && SETUP_STEPS.indexOf(this.page) === 0;
    if (!setupFirst) out.push(this.#barButton(LEFT_BTN, editor && this.mode !== "setup" ? "Cancel" : "Back", () => this.#back(), accent));
    if (editor) out.push(this.#barButton(RIGHT_BTN, "OK", () => this.#ok(), accent));
    return out;
  }

  #tile(rect: Rect, label: string, icon: (c: CanvasRenderingContext2D, x: number, y: number) => void, act: () => void, accent: string, value?: string): Btn {
    return {
      rect,
      act,
      draw: (c, focused, pressed) => {
        if (this.#dsi) {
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
        panel(c, rect.x, rect.y, rect.w, rect.h, 6, pressed ? mix(accent, "#ffffff", 0.7) : "#fdfdfd", focused ? mix(accent, "#303030", 0.2) : BORDER, focused ? 2 : 1);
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

  #build(accent: string): Btn[] {
    const p = useStore.getState().profile;
    const s = useStore.getState().settings;
    const out: Btn[] = [];
    const go = (pg: Page) => () => {
      this.#ctx.sound("open");
      this.#enter(pg, 0, 1);
    };
    const ic = (f: typeof iconUser) => (c: CanvasRenderingContext2D, x: number, y: number) => f(c, x, y, accent);
    const swatchIcon = (c: CanvasRenderingContext2D, x: number, y: number) => panel(c, x + 1, y + 2, 16, 14, 2, accent, "#606060");
    const textIcon = (ch: string) => (c: CanvasRenderingContext2D, x: number, y: number) => {
      panel(c, x, y + 1, 18, 16, 3, "#ffffff", accent);
      textCenter(c, ch, x + 9, y + 3, accent);
    };
    switch (this.page) {
      case "root":
        if (this.#dsi) {
          const icons = [
            ic(iconUser), textIcon("D"), ic(iconClock),
            (c: CanvasRenderingContext2D, x: number, y: number) => iconAlarm(c, x, y, accent, s.alarm.enabled),
            (c: CanvasRenderingContext2D, x: number, y: number) => iconBrightness(c, x, y, accent, system.brightness),
          ];
          DSI_ROOT_PAGES.forEach((pg, i) => {
            const rect = { x: 15, y: 8 + i * 30, w: 226, h: 26 };
            out.push(this.#tile(rect, pg === "user" ? "Profile" : TITLES[pg], icons[i], go(pg), accent));
          });
          break;
        }
        out.push(this.#tile({ x: 24, y: 40, w: 100, h: 84 }, "User", ic(iconUser), go("user"), accent));
        out.push(this.#tile({ x: 132, y: 40, w: 100, h: 84 }, "Clock", ic(iconClock), go("clock"), accent));
        break;
      case "user": {
        const rows: [string, Page, (c: CanvasRenderingContext2D, x: number, y: number) => void, string][] = [
          ["User Name", "name", textIcon("A"), p.nickname],
          ["Birthday", "birthday", textIcon("B"), `${p.birthMonth}/${p.birthDay}`],
          ["Favorite Color", "color", swatchIcon, ""],
          ["Message", "message", textIcon("M"), p.message.length > 10 ? Array.from(p.message).slice(0, 9).join("") + "…" : p.message],
        ];
        rows.forEach(([label, pg, icon, value], i) => out.push(this.#tile({ x: 16, y: 10 + i * 38, w: 224, h: 32 }, label, icon, go(pg), accent, value)));
        break;
      }
      case "clock": {
        const rows: [string, Page, (c: CanvasRenderingContext2D, x: number, y: number) => void, string][] = [
          ["Alarm", "alarm", (c, x, y) => iconAlarm(c, x, y, accent, s.alarm.enabled), s.alarm.enabled ? `${pad2(s.alarm.hour)}:${pad2(s.alarm.minute)}` : "OFF"],
          ["Date", "date", textIcon("D"), ""],
          ["Time", "time", ic(iconClock), ""],
        ];
        rows.forEach(([label, pg, icon, value], i) => out.push(this.#tile({ x: 16, y: 16 + i * 46, w: 224, h: 38 }, label, icon, go(pg), accent, value)));
        break;
      }
      case "brightness":
        for (let level = 0; level < system.brightnessLevels; level++) {
          const rect = { x: 24, y: 8 + level * 31, w: 208, h: 27 };
          out.push(this.#tile(rect, `Level ${level + 1}`, (c, x, y) => iconBrightness(c, x, y, accent, level), () => {
            this.#focus = level;
            this.#ctx.sound("select");
          }, accent));
        }
        break;
      case "color":
        FAVORITE_COLORS.forEach((col, i) => {
          const rect = { x: 39 + (i % 4) * 46, y: 14 + Math.floor(i / 4) * 36, w: 40, h: 30 };
          out.push({
            rect,
            act: () => {
              this.#dColor = i;
              this.#focus = i;
              this.#ctx.sound("tap");
            },
            draw: (c) => {
              const on = i === this.#dColor;
              if (on) rrectFill(c, rect.x - 3, rect.y - 3, rect.w + 6, rect.h + 6, 4, "#303030");
              panel(c, rect.x, rect.y, rect.w, rect.h, 3, col, on ? "#ffffff" : "#707070", on ? 2 : 1);
            },
          });
        });
        break;
      case "birthday":
      case "time":
      case "alarm":
        this.#fields().forEach((f, i) => {
          for (const dir of [1, -1]) {
            const rect = { x: f.cx - 22, y: dir > 0 ? 34 : 98, w: 44, h: 20 };
            out.push({
              rect,
              nav: false,
              act: () => {
                this.#field = i;
                f.step(dir);
                this.#ctx.sound("tap");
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
            act: () => (this.#field = i),
            draw: () => {},
          });
        });
        if (this.page === "alarm") {
          const rect = { x: 98, y: 138, w: 60, h: 22 };
          out.push({
            rect,
            nav: false,
            act: () => {
              this.#field = 2;
              this.#dAlarmOn = !this.#dAlarmOn;
              this.#ctx.sound("select");
            },
            draw: (c) => {
              const on = this.#dAlarmOn;
              panel(c, rect.x, rect.y, rect.w, rect.h, 5, on ? accent : "#e4e4e4", this.#field === 2 ? mix(accent, "#303030", 0.2) : BORDER, this.#field === 2 ? 2 : 1);
              textCenter(c, on ? "ON" : "OFF", rect.x + rect.w / 2, rect.y + 5, on ? onColor(accent) : GREY);
            },
          });
        }
        break;
      case "date": {
        const weeks = monthGrid(this.#dYear, this.#dMon0);
        const arrows: [Rect, number][] = [
          [{ x: 34, y: 8, w: 28, h: 20 }, -1],
          [{ x: 194, y: 8, w: 28, h: 20 }, 1],
        ];
        for (const [rect, d] of arrows)
          out.push({
            rect,
            nav: false,
            act: () => {
              this.#shiftMonth(d);
              this.#ctx.sound("tap");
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
                this.#dDate = day;
                this.#ctx.sound("tap");
              },
              draw: (c, _focused, pressed) => {
                const on = day === this.#dDate;
                if (on || pressed) rrectFill(c, rect.x, rect.y, rect.w, rect.h, 3, on ? accent : mix(accent, "#fff", 0.65));
                const tc = on ? onColor(accent) : col === 0 ? "#d83030" : col === 6 ? "#3050d8" : INK;
                textCenter(c, String(day), rect.x + rect.w / 2, rect.y + 3, tc);
              },
            });
          }),
        );
        break;
      }
    }
    out.push(...this.#bar(accent));
    return out;
  }

  #shiftMonth(d: number) {
    let m = this.#dMon0 + d;
    let y = this.#dYear;
    if (m < 0) {
      m = 11;
      y--;
    } else if (m > 11) {
      m = 0;
      y++;
    }
    y = wrap(y, 2000, 2099); // firmware range
    this.#dYear = y;
    this.#dMon0 = m;
    this.#dDate = Math.min(this.#dDate, daysInMonth(y, m));
  }

  #drawDateHeader(b: CanvasRenderingContext2D) {
    textCenter(b, `${MONTHS[this.#dMon0]} ${this.#dYear}`, 128, 12, INK);
    ["S", "M", "T", "W", "T", "F", "S"].forEach((d, i) =>
      textCenter(b, d, 51 + i * 22 + 11, 32, i === 0 ? "#d83030" : i === 6 ? "#3050d8" : GREY),
    );
    b.fillStyle = "#c8c8c8";
    b.fillRect(51, 44, 154, 1);
  }

  #drawFields(b: CanvasRenderingContext2D, accent: string) {
    const fs = this.#fields();
    fs.forEach((f, i) => {
      const focused = i === this.#field;
      const pressed = this.#pressed === i * 3 + 2;
      panel(b, f.cx - 22, 56, 44, 40, 4, pressed ? mix(accent, "#ffffff", 0.75) : "#ffffff",
        focused ? mix(accent, "#303030", 0.2) : BORDER, focused ? 2 : 1);
      const v = f.fmt(f.get());
      drawTextScaled(b, v, f.cx - measure(v), 64, INK, 2);
      textCenter(b, f.label, f.cx, 20, GREY);
    });
    if (this.page !== "birthday") drawTextScaled(b, ":", 128 - measure(":"), 64, INK, 2);
    else textCenter(b, MONTHS[this.#dMonth - 1], 128, 124, GREY);
  }

  #drawTextPage(b: CanvasRenderingContext2D, accent: string) {
    const isName = this.page === "name";
    const v = isName ? this.#dName : this.#dMessage;
    const max = isName ? NICKNAME_MAX : PROFILE_MESSAGE_MAX;
    panel(b, 16, 14, 224, 40, 4, "#ffffff", accent, 2);
    const tx = 24;
    const ty = isName ? 22 : 27;
    if (isName) drawTextScaled(b, v, tx, ty, INK, 2);
    else drawText(b, v, tx, ty, INK);
    const caretX = tx + measure(v) * (isName ? 2 : 1) + 1;
    if (this.#caretVisible) {
      b.fillStyle = accent;
      b.fillRect(caretX, ty, isName ? 2 : 1, isName ? 24 : 12);
    }
    const count = `${Array.from(v).length}/${max}`;
    drawText(b, count, 232 - measure(count), 40, GREY);
    this.#osk.draw(b, accent, this.#pressedKey);
  }

  // ---- input --------------------------------------------------------------

  cancelTouch() {
    if (this.#pressed === null && this.#pressedKey === null) return;
    this.#pressed = null;
    this.#pressedKey = null;
    this.#dirty = true;
  }

  touch(e: TouchEvent) {
    if (this.#leaving) return;
    if (e.phase === "cancel") return this.cancelTouch();
    // Editors slide under a fixed footer. During a slide, hit-test the visible
    // position of the active editor, including the onscreen keyboard.
    const x = e.y < FOOTER_Y ? e.x - this.#renderedOffset : e.x;
    if (e.phase === "down") {
      if (this.wantsText()) {
        this.#pressedKey = this.#osk.hit(x, e.y);
        if (this.#pressedKey) {
          this.#dirty = true;
          return;
        }
      }
      const i = this.#buttons.findIndex((btn) => inRect(btn.rect, x, e.y));
      if (i >= 0) {
        this.#pressed = i;
        this.#dirty = true;
      }
      return;
    }

    const key = this.#pressedKey;
    const index = this.#pressed;
    const btn = index === null ? undefined : this.#buttons[index];
    const overKey = key && key === this.#osk.hit(x, e.y);
    const overButton = btn && inRect(btn.rect, x, e.y);
    if (e.phase === "move") {
      if (!overKey && !overButton) this.cancelTouch();
      return;
    }
    this.cancelTouch();
    if (overKey) {
      const ch = this.#osk.press(key);
      if (ch) this.text(ch);
      else this.#ctx.sound("tap");
    } else if (overButton) {
      if (btn.nav !== false) this.#focus = index!;
      btn.act();
    }
  }

  button(b: Button, down: boolean) {
    if (!down || this.#leaving) return;
    this.#dirty = true;
    if (b === "B") return this.#back();
    const editor = !["root", "user", "clock"].includes(this.page);
    if (b === "A" || b === "START") {
      if (editor) return this.#ok();
      const btn = this.#buttons[this.#focus];
      if (btn) btn.act();
      return;
    }
    if ((b === "L" || b === "R") && this.page === "date") {
      this.#shiftMonth(b === "R" ? 1 : -1);
      this.#ctx.sound("tap");
      return;
    }
    if (b !== "UP" && b !== "DOWN" && b !== "LEFT" && b !== "RIGHT") return;
    const fs = this.#fields();
    if (fs.length) {
      const nf = fs.length + (this.page === "alarm" ? 1 : 0);
      if (b === "LEFT" || b === "RIGHT") {
        this.#field = wrap(this.#field + (b === "RIGHT" ? 1 : -1), 0, nf - 1);
        this.#ctx.sound("cursor");
      } else if (this.#field < fs.length) {
        fs[this.#field].step(b === "UP" ? 1 : -1);
        this.#ctx.sound("tap");
      } else {
        this.#dAlarmOn = !this.#dAlarmOn;
        this.#ctx.sound("select");
      }
      return;
    }
    if (this.page === "date") {
      const delta = b === "LEFT" ? -1 : b === "RIGHT" ? 1 : b === "UP" ? -7 : 7;
      const dim = daysInMonth(this.#dYear, this.#dMon0);
      let d = this.#dDate + delta;
      if (d < 1) {
        this.#shiftMonth(-1);
        d += daysInMonth(this.#dYear, this.#dMon0);
      } else if (d > dim) {
        d -= dim;
        this.#shiftMonth(1);
      }
      this.#dDate = d;
      this.#ctx.sound("tap");
      return;
    }
    if (this.wantsText()) return;
    const navs = this.#buttons.map((btn) => (btn.nav === false ? { x: -9999, y: -9999, w: 0, h: 0 } : btn.rect));
    const next = spatialNext(navs, this.#focus, b as Dir);
    if (next !== this.#focus && this.#buttons[next]?.nav !== false) {
      this.#focus = next;
      if (this.page === "color") this.#dColor = next;
      this.#ctx.sound("cursor");
    }
  }
}
