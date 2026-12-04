import { COMPOSE_LINE_H, FAVORITE_COLORS, INK_COLORS, SCREEN_H, SCREEN_W, type InkBitmap, type Member } from "@dualscreen/shared";
import { drawText, measure } from "../../screens/font";

/**
 * PictureChat drawing kit: palette, striped paper background, rounded button
 * sprites and message cards. Everything is drawn with integer fillRects so
 * output is pixel-identical across browsers.
 */
export const PAL = {
  paper: "#ffffff",
  stripe: "#eef2f4",
  panel: "#dfe6ea",
  panelEdge: "#a9b7bf",
  text: "#283038",
  textSoft: "#6b7a84",
  key: "#fdfdfd",
  keyShade: "#cfd8dd",
  keyEdge: "#8d9ca5",
  teal: "#38b2c6",
  tealDark: "#1d7b8d",
  tealLight: "#c4ecf2",
  tealPress: "#8fd6e2",
  red: "#d8403a",
};

export function rgb(hex: string): [number, number, number] {
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}
function hex([r, g, b]: number[]) {
  return "#" + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");
}
/** Mix a colour towards white (amt 0..1). */
export function tint(c: string, amt: number) {
  return hex(rgb(c).map((v) => v + (255 - v) * amt));
}
/** Mix a colour towards black (amt 0..1). */
export function shade(c: string, amt: number) {
  return hex(rgb(c).map((v) => v * (1 - amt)));
}
/** Readable text colour derived from a favourite colour (yellow/lime get darkened hard). */
export function inkFor(color: number) {
  const c = FAVORITE_COLORS[color];
  const [r, g, b] = rgb(c);
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  return lum > 150 ? shade(c, 0.55) : lum > 100 ? shade(c, 0.25) : c;
}

/** The striped "notepad" background used on both screens. */
export function paperBg(c: CanvasRenderingContext2D, x = 0, y = 0, w = SCREEN_W, h = SCREEN_H) {
  c.fillStyle = PAL.paper;
  c.fillRect(x, y, w, h);
  c.fillStyle = PAL.stripe;
  for (let yy = y + ((4 - (y % 4)) % 4); yy < y + h; yy += 4) c.fillRect(x, yy, w, 2);
}

export function frame(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string) {
  c.fillStyle = color;
  c.fillRect(x, y, w, 1);
  c.fillRect(x, y + h - 1, w, 1);
  c.fillRect(x, y, 1, h);
  c.fillRect(x + w - 1, y, 1, h);
}

/** Rounded rectangle (1px corner cut) with optional border. */
export function rrect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill: string, edge?: string) {
  c.fillStyle = fill;
  c.fillRect(x + 1, y + 1, w - 2, h - 2);
  if (!edge) {
    c.fillRect(x + 1, y, w - 2, 1);
    c.fillRect(x + 1, y + h - 1, w - 2, 1);
    c.fillRect(x, y + 1, 1, h - 2);
    c.fillRect(x + w - 1, y + 1, 1, h - 2);
    return;
  }
  c.fillStyle = edge;
  c.fillRect(x + 1, y, w - 2, 1);
  c.fillRect(x + 1, y + h - 1, w - 2, 1);
  c.fillRect(x, y + 1, 1, h - 2);
  c.fillRect(x + w - 1, y + 1, 1, h - 2);
}

export type ButtonState = "up" | "down" | "on";

/** A rounded button sprite: raised when up, sunk + teal when pressed, teal when toggled on. */
export function button(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, state: ButtonState) {
  if (state === "up") {
    rrect(c, x, y, w, h, PAL.key, PAL.keyEdge);
    c.fillStyle = PAL.keyShade;
    c.fillRect(x + 1, y + h - 2, w - 2, 1);
    c.fillRect(x + w - 2, y + 1, 1, h - 3);
  } else if (state === "down") {
    rrect(c, x, y, w, h, PAL.tealPress, PAL.tealDark);
    c.fillStyle = PAL.teal;
    c.fillRect(x + 1, y + 1, w - 2, 1);
  } else {
    rrect(c, x, y, w, h, PAL.tealLight, PAL.tealDark);
    c.fillStyle = "#ffffff";
    c.fillRect(x + 1, y + 1, w - 2, 1);
  }
}

/** Centred label; pressed buttons nudge their label down one pixel. */
export function label(c: CanvasRenderingContext2D, text: string, x: number, y: number, w: number, h: number, state: ButtonState, color = PAL.text) {
  const compact = measure(text) - 1 > w - 3;
  const inkWidth = measure(text, compact) - 1;
  const tx = x + Math.floor((w - inkWidth) / 2);
  const ty = y + Math.floor((h - 12) / 2) + (state === "down" ? 1 : 0);
  drawText(c, text, tx, ty, color, compact);
}

/** Room letter tile, e.g. the ■ in "Now entering ■". */
export function roomTile(c: CanvasRenderingContext2D, x: number, y: number, letter: string, size = 11) {
  rrect(c, x, y, size, size, PAL.teal, PAL.tealDark);
  const g = measure(letter) - 1;
  drawText(c, letter, x + Math.floor((size - g) / 2), y + Math.floor((size - 12) / 2) - 1 + (size >= 14 ? 1 : 0), "#ffffff");
}

/** Signal-strength bars (0..4). */
export function signal(c: CanvasRenderingContext2D, x: number, y: number, bars: number, color = PAL.tealDark) {
  for (let i = 0; i < 4; i++) {
    const h = 2 + i * 2;
    c.fillStyle = i < bars ? color : PAL.keyShade;
    c.fillRect(x + i * 3, y + 8 - h, 2, h);
  }
}

// ---- message cards -----------------------------------------------------------

const RGB_INK = INK_COLORS.map((h) => (h === "transparent" ? [0, 0, 0, 0] : [...rgb(h), 255]));
const inkCache = new WeakMap<InkBitmap, HTMLCanvasElement>();

export class InkCanvas {
  readonly canvas = document.createElement("canvas");
  private ctx: CanvasRenderingContext2D;
  private image: ImageData;

  constructor(w: number, h: number) {
    this.canvas.width = w;
    this.canvas.height = h;
    this.ctx = this.canvas.getContext("2d")!;
    this.image = this.ctx.createImageData(w, h);
  }

  update(bmp: InkBitmap) {
    const data = this.image.data;
    for (let i = 0; i < bmp.px.length; i++) {
      const v = RGB_INK[bmp.px[i]] ?? RGB_INK[1];
      data[i * 4] = v[0];
      data[i * 4 + 1] = v[1];
      data[i * 4 + 2] = v[2];
      data[i * 4 + 3] = v[3];
    }
    this.ctx.putImageData(this.image, 0, 0);
  }
}

function inkCanvas(bmp: InkBitmap): HTMLCanvasElement {
  const cached = inkCache.get(bmp);
  if (cached) return cached;
  const ink = new InkCanvas(bmp.w, bmp.h);
  ink.update(bmp);
  inkCache.set(bmp, ink.canvas);
  return ink.canvas;
}

export function nameTagWidth(nickname: string) {
  return measure(nickname) + 6;
}

/**
 * A message card: white paper with ruled lines tinted in the sender's colour,
 * a frame in their colour and their name tag over the ink in the top-left.
 * Outer size is (bmp.w + 2) × (bmp.h + 2).
 */
export function drawMessage(c: CanvasRenderingContext2D, x: number, y: number, from: Pick<Member, "nickname" | "color">, bmp: InkBitmap, ink = inkCanvas(bmp)) {
  const col = FAVORITE_COLORS[from.color];
  const w = bmp.w + 2;
  const h = bmp.h + 2;
  rrect(c, x, y, w, h, PAL.paper, col);
  c.fillStyle = tint(col, 0.78);
  for (let ly = COMPOSE_LINE_H; ly < bmp.h; ly += COMPOSE_LINE_H) c.fillRect(x + 1, y + ly, bmp.w, 1);
  c.drawImage(ink, x + 1, y + 1);
  // Draw the tag last so it also covers ink made before a queued sender renamed.
  const tagW = nameTagWidth(from.nickname);
  c.fillStyle = tint(col, 0.62);
  c.fillRect(x + 1, y + 1, tagW, COMPOSE_LINE_H - 1);
  c.fillStyle = col;
  c.fillRect(x + 1 + tagW, y + 1, 1, COMPOSE_LINE_H - 1);
  c.fillRect(x + 1, y + COMPOSE_LINE_H, tagW + 1, 1);
  drawText(c, from.nickname, x + 4, y + 2, inkFor(from.color));
}

// ---- tool icons ------------------------------------------------------------

/** Tiny pixel-art icons for the tool column. (cx, cy) is the icon centre. */
export function toolIcon(c: CanvasRenderingContext2D, id: string, cx: number, cy: number, rainbow = false) {
  c.fillStyle = PAL.text;
  const px = (x: number, y: number, w = 1, h = 1) => c.fillRect(cx + x, cy + y, w, h);
  switch (id) {
    case "up":
      for (let i = 0; i < 5; i++) px(-i, -2 + i, i * 2 + 1, 1);
      break;
    case "down":
      for (let i = 0; i < 5; i++) px(-i, 2 - i, i * 2 + 1, 1);
      break;
    case "pen": {
      // pencil, tip bottom-left
      const body = rainbow ? ["#fb0018", "#fb9200", "#f3e300", "#00fb00", "#30baf3", "#8a00d3"] : null;
      for (let i = 0; i < 6; i++) {
        c.fillStyle = body ? body[i] : PAL.text;
        px(-2 + i, 3 - i, 2, 1);
        px(-1 + i, 3 - i, 2, 1);
      }
      c.fillStyle = PAL.text;
      px(-4, 4, 1, 1);
      px(-3, 4, 1, 1);
      px(-3, 3, 1, 1);
      break;
    }
    case "eraser":
      px(-4, -2, 9, 1);
      px(-4, 3, 9, 1);
      px(-4, -2, 1, 6);
      px(4, -2, 1, 6);
      px(-1, -2, 1, 6);
      c.fillStyle = PAL.keyShade;
      px(0, -1, 4, 4);
      break;
    case "thick":
      px(-2, -2, 4, 4);
      break;
    case "thin":
      px(-1, -1, 2, 2);
      break;
    case "exit":
      for (let i = 0; i < 7; i++) {
        px(-3 + i, -3 + i, 1, 1);
        px(3 - i, -3 + i, 1, 1);
        px(-3 + i + 1, -3 + i, 1, 1);
        px(3 - i - 1, -3 + i, 1, 1);
      }
      break;
  }
}
