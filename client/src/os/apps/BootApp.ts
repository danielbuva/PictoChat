import { isDSiModel, type App, type AppContext, type Button, type TouchEvent } from "../types";
import { drawText, measure, FONT_HEIGHT } from "../../screens/font";
import { SCREEN_H, SCREEN_W } from "@pictochat/shared";
import { useStore, type ConsoleModel } from "../../store/profile";
import { drawDSiNotice } from "../ui/dsiDraw";
import { drawBold, iconWarning, textCenter, wrapText } from "../ui/draw";

/**
 * Power-on sequence, after the original firmware's rhythm:
 *   1. backlight comes up on white screens with a start-up chime (no logos);
 *   2. the warning screen fades in — notice text on the top screen,
 *      "Touch the Touch Screen to continue." on the bottom;
 *   3. touch → fade to white → first-boot setup (if not configured) or the menu.
 *
 * The notice text is our own (an unofficial fan-project notice), set in the
 * original layout: bold heading with warning triangle, centred upper-case body.
 */
export const BOOT_NOTICE = {
  heading: "Notice - fan project",
  body: [
    "This is an unofficial, non-commercial fan recreation. It is not affiliated with or endorsed by Nintendo.",
    "Please take a break every hour, and be kind to everyone you chat with.",
  ],
};
const HEADING = BOOT_NOTICE.heading.toUpperCase();
const BODY = BOOT_NOTICE.body.map((paragraph) => paragraph.toUpperCase());
const PROMPT = "Touch the Touch Screen to continue.";

/** Seconds: intro (white + chime) then warning fade-in. */
const INTRO = 1.6;
const FADE_IN = 0.45;
/** Input ignored for a moment after the warning appears, like the firmware. */
const ACCEPT_AFTER = INTRO + FADE_IN + 0.25;

export class BootApp implements App {
  readonly id = "boot";
  private ctx!: AppContext;
  private t = 0;
  private dsi = false;
  private done = false;
  private drawnWarning = false;
  private continueRequested = false;

  constructor(model = useStore.getState().hardware.model) {
    this.setModel(model);
  }

  setModel(model: ConsoleModel) {
    this.dsi = isDSiModel(model);
    this.drawnWarning = false;
  }

  start(ctx: AppContext) {
    this.ctx = ctx;
    ctx.sound("boot");
  }
  stop() {}

  frame(dt: number) {
    this.t += dt;
    if (this.continueRequested) this.advance();
    const { top, bottom } = this.ctx.screens;
    if (this.t < INTRO) {
      // Backlight ramps up from black to white.
      const k = Math.min(1, this.t / 0.35);
      const v = Math.round(255 * k);
      const col = `rgb(${v},${v},${v})`;
      top.clear(col);
      bottom.clear(col);
      return true;
    }
    const a = Math.min(1, (this.t - INTRO) / FADE_IN);
    if (a >= 1 && this.drawnWarning) return false;
    this.drawWarning(a);
    this.drawnWarning = a >= 1;
    return true;
  }

  private drawWarning(alpha: number) {
    const { top, bottom } = this.ctx.screens;
    top.clear("#fff");
    bottom.clear("#fff");
    const t = top.ctx;
    const b = bottom.ctx;
    if (this.dsi) return drawDSiNotice(t, b, HEADING, BODY, PROMPT, alpha);
    t.globalAlpha = alpha;
    b.globalAlpha = alpha;

    // Heading: triangle + bold caps, centred.
    const hw = measure(HEADING) + 1 + 17;
    const hx = Math.round((SCREEN_W - hw) / 2);
    const lines: string[][] = BODY.map((p) => wrapText(p, 224));
    const lh = FONT_HEIGHT + 2;
    const bodyH = lines.reduce((n, l) => n + l.length * lh, 0) + (lines.length - 1) * 10;
    const totalH = 16 + 14 + bodyH;
    let y = Math.round((SCREEN_H - totalH) / 2);
    iconWarning(t, hx, y, "#303030");
    drawBold(t, HEADING, hx + 17, y + 1, "#303030");
    y += 16;
    t.fillStyle = "#303030";
    t.fillRect(16, y + 4, SCREEN_W - 32, 1);
    y += 14;
    for (const para of lines) {
      for (const l of para) {
        textCenter(t, l, SCREEN_W / 2, y, "#303030");
        y += lh;
      }
      y += 10;
    }

    drawText(b, PROMPT, Math.round((SCREEN_W - measure(PROMPT)) / 2), Math.round(SCREEN_H / 2 - FONT_HEIGHT / 2), "#303030");
    t.globalAlpha = 1;
    b.globalAlpha = 1;
  }

  private advance() {
    if (this.done || this.t < ACCEPT_AFTER) return;
    this.done = true;
    this.continueRequested = false;
    this.ctx.sound("select");
    const configured = useStore.getState().profile.configured;
    this.ctx.transition(configured ? "menu" : "setup", { color: "#fff", duration: 0.35 });
  }

  /** Queue a native Continue activation if the boot warning has only just opened. */
  requestContinue() {
    this.continueRequested = true;
    this.advance();
    return () => { this.continueRequested = false; };
  }

  touch(e: TouchEvent) {
    if (e.phase === "down") this.advance();
  }
  button(b: Button, down: boolean) {
    // The firmware also accepts A/Start on this screen.
    if (down && (b === "A" || b === "START")) this.advance();
  }
}
