import { SCREEN_H, SCREEN_W } from "@dualscreen/shared";
import { drawText, measure, FONT_HEIGHT } from "../../screens/font";
import type { Screens } from "../types";
import type { SetupProfile } from "../apps/SettingsApp";
import { monthGrid, MONTHS, pad2, type Alarm } from "../time";
import { dsiHeader, drawDSiNotice } from "./dsiDraw";
import { SEARCH_CANCEL as CANCEL } from "./nav";
import { disc, drawBold, drawTextScaled, gridBg, iconWarning, iconWaves, line, mix, onColor, panel, rrectFill, textCenter, wrapText } from "./draw";

export function drawWelcome(
  { top, bottom }: Screens, dsi: boolean, heading: string, body: string[], prompt: string, alpha: number,
) {
  top.clear("#fff");
  bottom.clear("#fff");
  const t = top.ctx;
  const b = bottom.ctx;
  if (dsi) return drawDSiNotice(t, b, heading, body, prompt, alpha);
  t.globalAlpha = alpha;
  b.globalAlpha = alpha;

  // Heading: triangle + bold caps, centred.
  const hw = measure(heading) + 1 + 17;
  const hx = Math.round((SCREEN_W - hw) / 2);
  const lines: string[][] = body.map((p) => wrapText(p, 224));
  const lh = FONT_HEIGHT + 2;
  const bodyH = lines.reduce((n, l) => n + l.length * lh, 0) + (lines.length - 1) * 10;
  const totalH = 16 + 14 + bodyH;
  let y = Math.round((SCREEN_H - totalH) / 2);
  iconWarning(t, hx, y, "#303030");
  drawBold(t, heading, hx + 17, y + 1, "#303030");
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

  drawText(b, prompt, Math.round((SCREEN_W - measure(prompt)) / 2), Math.round(SCREEN_H / 2 - FONT_HEIGHT / 2), "#303030");
  t.globalAlpha = 1;
  b.globalAlpha = 1;
}

export function drawSearchStatus(t: CanvasRenderingContext2D, accent: string, dots: number) {
  gridBg(t, SCREEN_W, SCREEN_H);
  t.fillStyle = accent;
  t.fillRect(0, 0, SCREEN_W, 18);
  drawBold(t, "Wireless Search", 6, 3, onColor(accent));
  panel(t, 24, 60, 208, 72, 6, "#ffffff", "#b4b4b4");
  textCenter(t, "Looking for software", 128, 78, "#303030");
  textCenter(t, "available for download...", 128, 92, "#303030");
  textCenter(t, ".".repeat(dots) + " ".repeat(3 - dots), 128, 108, "#8a8a8a");
}

export function drawSearch(b: CanvasRenderingContext2D, accent: string, phase: number, pressed: boolean) {
  gridBg(b, SCREEN_W, SCREEN_H);
  // Scaled-up waves: draw the icon at 1x in the centre (crisp), with a soft halo.
  rrectFill(b, 104, 56, 48, 48, 10, mix(accent, "#ffffff", 0.85));
  iconWaves(b, 119, 66, accent, phase);
  textCenter(b, "Searching...", 128, 116, "#8a8a8a");
  rrectFill(b, CANCEL.x + 1, CANCEL.y + 2, CANCEL.w, CANCEL.h, 5, "#d8d8d8");
  const y = CANCEL.y + Number(pressed);
  panel(b, CANCEL.x, y, CANCEL.w, CANCEL.h, 5, pressed ? mix(accent, "#ffffff", 0.6) : "#fdfdfd", "#a8a8a8");
  textCenter(b, "Cancel", CANCEL.x + CANCEL.w / 2, y + 5, "#303030");
}

/** Wireframe mark for an empty tray slot. */
const SLOT_CORNERS = [[0, 4], [9, 0], [18, 4], [9, 8], [0, 4], [0, 11], [9, 15], [18, 11], [18, 4]];

export function drawEmptySlot(c: CanvasRenderingContext2D, x: number, y: number) {
  const col = "#879baa";
  for (let i = 1; i < SLOT_CORNERS.length; i++) {
    const [ax, ay] = SLOT_CORNERS[i - 1];
    const [bx, by] = SLOT_CORNERS[i];
    line(c, x + ax, y + ay, x + bx, y + by, 1, col);
  }
  line(c, x + 9, y + 8, x + 9, y + 15, 1, col);
}

const INK = "#303030";
const GREY = "#8a8a8a";

export type SettingsSummary = { kind: "light"; level: number; levels: number } |
  { kind: "clock"; now: Date; alarm: Alarm } |
  { kind: "profile"; profile: Omit<SetupProfile, "color">; color: string };

export function drawSettingsTop(
  t: CanvasRenderingContext2D, dsi: boolean, title: string, detail: string, help: string,
  accent: string, summary: SettingsSummary,
) {
  const fg = dsi ? "#ffffff" : onColor(accent);
  if (dsi) {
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
  if (detail) drawText(t, detail, SCREEN_W - 6 - measure(detail), 3, mix(fg, accent, dsi ? 0 : 0.3));
  panel(t, 8, 26, 240, 46, 4, "#ffffff", "#b4b4b4");
  wrapText(help, 226)
    .slice(0, 3)
    .forEach((l, i) => drawText(t, l, 15, 30 + i * 13, INK));

  // Summary card: the profile, or the console clock.
  panel(t, 8, 80, 240, 104, 4, "#ffffff", "#b4b4b4");

  panel(t, 8, 80, 240, 104, 4, "#ffffff", "#b4b4b4");
  if (summary.kind === "light") {
    textCenter(t, `Brightness  ${summary.level + 1} / ${summary.levels}`, 128, 117, INK);
  } else if (summary.kind === "clock") {
    drawClockCard(t, accent, summary.now, summary.alarm);
  } else {
    drawProfileCard(t, summary.color, summary.profile);
  }
}

function drawProfileCard(t: CanvasRenderingContext2D, accent: string, profile: Omit<SetupProfile, "color">) {
  rrectFill(t, 16, 88, 6, 88, 2, accent);
  const row = (y: number, label: string, value: string) => {
    drawText(t, label, 30, y, GREY);
    drawText(t, value, 110, y, INK);
  };
  row(92, "User Name", profile.nickname || "-");
  row(114, "Birthday", `${MONTHS[profile.birthMonth - 1]} ${profile.birthDay}`);
  drawText(t, "Favorite Color", 30, 136, GREY);
  panel(t, 110, 134, 30, 14, 2, accent, "#606060");
  drawText(t, "Message", 30, 158, GREY);
  drawText(t, profile.message || "-", 110, 158, INK);
}


function drawClockCard(t: CanvasRenderingContext2D, accent: string, now: Date, a: Alarm) {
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

export function drawMenuInfo(c: CanvasRenderingContext2D, now: Date, accent: string) {
  drawMenuClock(c, now, 66, 103, accent);
  drawMenuCalendar(c, now, accent);
}

function drawMenuClock(c: CanvasRenderingContext2D, now: Date, cx: number, cy: number, accent: string) {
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

function drawMenuCalendar(c: CanvasRenderingContext2D, now: Date, accent: string) {
  const px = 134;
  const py = 20;
  panel(c, px, py, 118, 168, 4, "#ffffff", "#b4b4b4");
  const year = now.getFullYear();
  const mon = now.getMonth();
  const big = String(mon + 1);
  const bx = px + 8;
  const end = drawTextScaled(c, big, bx, py + 3, INK, 2);
  drawText(c, String(year), end + 5, py + 4, GREY);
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
