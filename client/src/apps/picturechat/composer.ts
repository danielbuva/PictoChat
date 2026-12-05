import {
  COMPOSE_H,
  COMPOSE_LINE_H,
  COMPOSE_LINES,
  COMPOSE_W,
  INK_BLACK,
  INK_NONE,
  INK_RAINBOW_FIRST,
  INK_RAINBOW_LAST,
  cloneBitmap,
  createBitmap,
  type InkBitmap,
} from "@dualscreen/shared";
import { glyph, measure } from "../../screens/font";

export type Tool = "pen" | "eraser";
export type PenSize = "thin" | "thick";

/** Logical pixels of stylus travel per rainbow swatch. */
const RAINBOW_SPAN = 4;

/**
 * Message composition state: the ink bitmap plus a text cursor for keyboard
 * entry. Coordinates are composition-local logical pixels.
 */
export class Composer {
  bitmap: InkBitmap = createBitmap();
  tool: Tool = "pen";
  size: PenSize = "thin";
  rainbow = false;
  /** Reserved name-tag area on the first line (no ink can go there). */
  nameTagW = 0;
  cursorX = 0;
  cursorLine = 0;
  private rainbowIdx = INK_RAINBOW_FIRST;
  private rainbowStep = 0;
  private last: { x: number; y: number } | null = null;
  private drawing = false;
  dirty = true;
  inkDirty = true;

  setNameTag(w: number) {
    if (this.nameTagW === w) return;
    const atHome = this.cursorLine === 0 && this.cursorX === this.lineStart(0) && this.typed.length === 0;
    this.nameTagW = w;
    this.clearNameTag();
    this.typed = this.typed.filter((cell) => cell.line !== 0 || cell.x >= w);
    if (this.cursorLine === 0) this.cursorX = atHome ? this.lineStart(0) : Math.max(this.cursorX, this.lineStart(0));
    this.dirty = true;
  }

  home() {
    this.cursorLine = 0;
    this.cursorX = this.nameTagW + 2;
    this.typed = [];
    this.hardBreaks.clear();
  }

  clear() {
    this.bitmap.px.fill(0);
    this.home();
    this.drawing = false;
    this.inkDirty = true;
    this.dirty = true;
  }

  /** Fit the entire copy around the name tag before overlaying its ink on the current draft. */
  load(b: InkBitmap): boolean {
    let right = 0, down = 0;
    let lastX = -1, lastY = -1;
    for (let y = 0; y < b.h; y++) {
      for (let x = 0; x < b.w; x++) {
        if (!b.px[y * b.w + x]) continue;
        lastX = Math.max(lastX, x);
        lastY = y;
        if (y < COMPOSE_LINE_H && x < this.nameTagW) {
          right = Math.max(right, this.nameTagW - x);
          down = Math.max(down, COMPOSE_LINE_H - y);
        }
      }
    }
    const fitsRight = lastX + right < COMPOSE_W && lastY < COMPOSE_H;
    const fitsDown = lastX < COMPOSE_W && lastY + down < COMPOSE_H;
    if (!fitsRight && !fitsDown) return false;
    if (fitsRight && (!fitsDown || right <= down)) down = 0;
    else right = 0;

    for (let y = 0; y <= lastY; y++) {
      for (let x = 0; x <= lastX; x++) {
        const ink = b.px[y * b.w + x];
        if (ink !== INK_NONE) this.setPixel((y + down) * COMPOSE_W + x + right, ink);
      }
    }
    this.drawing ||= lastX >= 0;
    this.dirty = true;
    return true;
  }

  snapshot(): InkBitmap {
    return cloneBitmap(this.bitmap);
  }

  private clearNameTag() {
    for (let y = 0; y < COMPOSE_LINE_H; y++) {
      for (let x = 0; x < this.nameTagW; x++) this.setPixel(y * COMPOSE_W + x, INK_NONE);
    }
  }

  private setPixel(i: number, v: number) {
    if (this.bitmap.px[i] === v) return;
    this.bitmap.px[i] = v;
    this.inkDirty = true;
  }

  private ink(): number {
    if (this.tool === "eraser") return INK_NONE;
    if (!this.rainbow) return INK_BLACK;
    return this.rainbowIdx;
  }

  private plot(x: number, y: number, v: number) {
    // thin pen: 1px; thick pen: 2×2; eraser: thin 2×2 / thick 4×4 (matches the size toggle).
    const n = this.tool === "eraser" ? (this.size === "thick" ? 4 : 2) : this.size === "thick" ? 2 : 1;
    const o = -Math.floor((n - 1) / 2);
    for (let dy = o; dy < o + n; dy++)
      for (let dx = o; dx < o + n; dx++) {
        const px = x + dx;
        const py = y + dy;
        if (px < 0 || py < 0 || px >= COMPOSE_W || py >= COMPOSE_H) continue;
        if (py < COMPOSE_LINE_H && px < this.nameTagW) continue;
        this.setPixel(py * COMPOSE_W + px, v);
      }
  }

  private line(x0: number, y0: number, x1: number, y1: number) {
    // Bresenham — guarantees continuous strokes regardless of pointer event rate.
    let dx = Math.abs(x1 - x0);
    let dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    // The start pixel was already painted by the preceding sample.
    while (x0 !== x1 || y0 !== y1) {
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        x0 += sx;
      }
      if (e2 <= dx) {
        err += dx;
        y0 += sy;
      }
      if (this.rainbow && this.tool === "pen" && ++this.rainbowStep === RAINBOW_SPAN) {
        this.rainbowStep = 0;
        this.rainbowIdx = this.rainbowIdx >= INK_RAINBOW_LAST ? INK_RAINBOW_FIRST : this.rainbowIdx + 1;
      }
      this.plot(x0, y0, this.ink());
    }
  }

  strokeStart(x: number, y: number) {
    this.drawing = true;
    const p = { x: Math.floor(x), y: Math.floor(y) };
    this.last = p;
    this.plot(p.x, p.y, this.ink());
    this.dirty = true;
  }

  strokeMove(x: number, y: number) {
    if (!this.last) return;
    const p = { x: Math.floor(x), y: Math.floor(y) };
    if (p.x === this.last.x && p.y === this.last.y) return;
    this.line(this.last.x, this.last.y, p.x, p.y);
    this.last = p;
    this.dirty = true;
  }

  strokeEnd() {
    this.last = null;
  }

  /** Cells of characters typed with the keyboard, so backspace removes exactly one. */
  private typed: { line: number; x: number; adv: number; ch: string }[] = [];
  private hardBreaks = new Set<number>();

  typedDescription(): string {
    if (this.drawing) return "";
    return this.typed.map((cell, index) =>
      (cell.line !== this.typed[index - 1]?.line && this.hardBreaks.has(cell.line) ? " " : "") + cell.ch).join("");
  }

  private lineStart(line: number) {
    return line === 0 ? this.nameTagW + 2 : 2;
  }

  /** Rasterize a glyph into the ink bitmap with its line-box top-left at (x, y). */
  private stampGlyph(ch: string, x: number, y: number) {
    const g = glyph(ch);
    const v = INK_BLACK; // typed characters are always black ink, even with the rainbow pen
    for (let gy = 0; gy < g.h; gy++)
      for (let gx = 0; gx < g.w; gx++) {
        if (!g.bits[gy * g.w + gx]) continue;
        const px = x + gx;
        const py = y + gy;
        if (px < 0 || py < 0 || px >= COMPOSE_W || py >= COMPOSE_H) continue;
        if (py < COMPOSE_LINE_H && px < this.nameTagW) continue;
        this.setPixel(py * COMPOSE_W + px, v);
      }
  }

  /** Type a character at the cursor, wrapping lines. Returns false if the box is full. */
  type(ch: string): boolean {
    if (ch === "\n") return this.newline();
    const g = glyph(ch);
    if (this.cursorX + g.w > COMPOSE_W) {
      if (!this.newline(false)) return false;
    }
    this.stampGlyph(ch, this.cursorX, this.cursorLine * COMPOSE_LINE_H + 2);
    this.typed.push({ line: this.cursorLine, x: this.cursorX, adv: g.advance, ch });
    if (this.typed.length > 256) this.typed.shift();
    this.cursorX += g.advance;
    this.dirty = true;
    return true;
  }

  /** Replace the kana immediately to the left of the cursor within its fixed-width cell. */
  convertLastKana(convert: (ch: string) => string): boolean {
    const last = this.typed.at(-1);
    if (!last || last.line !== this.cursorLine || last.x + last.adv !== this.cursorX) return false;
    const ch = convert(last.ch);
    if (ch === last.ch) return false;
    const before = glyph(last.ch);
    const after = glyph(ch);
    const y = last.line * COMPOSE_LINE_H + 2;
    for (let row = 0; row < before.h; row++) {
      for (let col = 0; col < before.w; col++) {
        const i = row * before.w + col;
        if (before.bits[i] && !after.bits[i]) this.setPixel((y + row) * COMPOSE_W + last.x + col, INK_NONE);
      }
    }
    this.stampGlyph(ch, last.x, y);
    last.ch = ch;
    this.dirty = true;
    return true;
  }

  /**
   * Drag-and-drop typing: drop a character anywhere in the box. (x, y) is the
   * centre of the dropped glyph; the text cursor follows the dropped character.
   */
  drop(ch: string, x: number, y: number): boolean {
    const g = glyph(ch);
    const gx = Math.round(x - g.w / 2);
    const gy = Math.round(y - g.h / 2);
    if (gx + g.w <= 0 || gy + g.h <= 0 || gx >= COMPOSE_W || gy >= COMPOSE_H) return false;
    this.drawing = true;
    this.stampGlyph(ch, gx, gy);
    const line = Math.max(0, Math.min(COMPOSE_LINES - 1, Math.floor((gy + g.h / 2) / COMPOSE_LINE_H)));
    this.cursorLine = line;
    this.cursorX = Math.max(this.lineStart(line), Math.min(COMPOSE_W, gx + g.advance));
    this.typed = [];
    this.dirty = true;
    return true;
  }

  newline(hardBreak = true): boolean {
    if (this.cursorLine >= COMPOSE_LINES - 1) return false;
    this.cursorLine++;
    if (hardBreak) this.hardBreaks.add(this.cursorLine);
    this.cursorX = 2;
    this.dirty = true;
    return true;
  }

  /** Backspace: erase the character left of the cursor (or step back a line). */
  backspace() {
    const last = this.typed[this.typed.length - 1];
    const top = this.cursorLine * COMPOSE_LINE_H + 1;
    const eraseCell = (x0: number, x1: number) => {
      x0 = Math.max(this.cursorLine === 0 ? this.nameTagW : 0, x0);
      for (let y = top; y < top + COMPOSE_LINE_H - 1; y++) {
        for (let x = x0; x < Math.min(COMPOSE_W, x1); x++) this.setPixel(y * COMPOSE_W + x, INK_NONE);
      }
    };
    if (last && last.line === this.cursorLine && last.x + last.adv === this.cursorX) {
      this.typed.pop();
      eraseCell(last.x, this.cursorX);
      this.cursorX = last.x;
      this.dirty = true;
      return;
    }
    if (this.cursorX <= this.lineStart(this.cursorLine)) {
      if (this.cursorLine === 0) return;
      this.hardBreaks.delete(this.cursorLine);
      this.cursorLine--;
      // Move back to the end of ink on the previous line.
      const t = this.cursorLine * COMPOSE_LINE_H;
      let lastX = this.lineStart(this.cursorLine);
      for (let y = t; y < t + COMPOSE_LINE_H; y++)
        for (let x = COMPOSE_W - 1; x >= lastX; x--) if (this.bitmap.px[y * COMPOSE_W + x]) lastX = x + 2;
      this.cursorX = Math.min(COMPOSE_W, lastX);
      this.dirty = true;
      return;
    }
    const w = measure("m");
    this.drawing = true;
    const x0 = Math.max(this.lineStart(this.cursorLine) - 2, this.cursorX - w);
    eraseCell(x0, this.cursorX);
    this.cursorX = x0;
    this.dirty = true;
  }

  isEmpty() {
    return !this.bitmap.px.some((v) => v !== 0);
  }
}
