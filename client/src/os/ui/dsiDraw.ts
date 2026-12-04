import { SCREEN_H, SCREEN_W } from "@dualscreen/shared";
import { drawText, measure } from "../../screens/font";
import { drawBold, iconWarning, mix, panel, textCenter, wrapText } from "./draw";

type Canvas = CanvasRenderingContext2D;

export const DSI_INK = "#34414e";
export const DSI_BLUE = "#35668e";

export function dsiSilver(c: Canvas, x: number, y: number, w: number, h: number) {
  const sheen = c.createLinearGradient(0, y, 0, y + h);
  sheen.addColorStop(0, "#f5f7f8");
  sheen.addColorStop(0.49, "#e4e9ee");
  sheen.addColorStop(0.5, "#d5dde5");
  sheen.addColorStop(1, "#e6ecf1");
  c.fillStyle = sheen;
  c.fillRect(x, y, w, h);
}

export function dsiHeader(c: Canvas, title: string, accent = DSI_BLUE) {
  c.fillStyle = mix(accent, "#ffffff", 0.18);
  c.fillRect(0, 0, SCREEN_W, 10);
  c.fillStyle = accent;
  c.fillRect(0, 10, SCREEN_W, 10);
  c.fillStyle = mix(accent, "#000000", 0.24);
  c.fillRect(0, 20, SCREEN_W, 1);
  drawBold(c, title, 8, 4, "#ffffff");
}

export function drawDSiNotice(top: Canvas, bottom: Canvas, heading: string, body: string[], prompt: string, alpha: number) {
  top.save();
  bottom.save();
  top.globalAlpha = alpha;
  bottom.globalAlpha = alpha;
  const headingX = Math.round((SCREEN_W - measure(heading) - 20) / 2);
  iconWarning(top, headingX, 34, "#986515");
  drawBold(top, heading, headingX + 19, 34, DSI_INK);
  let y = 64;
  for (const paragraph of body) {
    for (const line of wrapText(paragraph, 220)) {
      textCenter(top, line, SCREEN_W / 2, y, DSI_INK);
      y += 14;
    }
    y += 10;
  }
  panel(bottom, 19, 75, 218, 42, 8, "#f4f7fa", "#b8c5d0");
  textCenter(bottom, prompt, SCREEN_W / 2, SCREEN_H / 2 - 6, DSI_INK);
  top.restore();
  bottom.restore();
}
