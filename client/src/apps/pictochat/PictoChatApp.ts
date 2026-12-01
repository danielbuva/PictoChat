import {
  COMPOSE_LINE_H,
  COMPOSE_W,
  FAVORITE_COLORS,
  INK_COLORS,
  ROOM_CAPACITY,
  ROOM_NAMES,
  SCREEN_H,
  SCREEN_W,
  decodeBitmap,
  encodeBitmap,
  trimToLines,
  type ChatMessage,
  type InkBitmap,
  type Member,
} from "@pictochat/shared";
import type { App, AppContext, Button, TouchEvent } from "../../os/types";
import { drawText, measure } from "../../screens/font";
import { useStore } from "../../store/profile";
import { Composer } from "./composer";
import { KEYBOARDS, keyAt, type KeyboardMode } from "./keyboard";
import { getNet } from "./session";
import type { NetEvent } from "./net";

// ---- bottom-screen layout (logical px) ------------------------------------
const BOX = { x: 24, y: 3, w: COMPOSE_W, h: 80 };
const KB = { x: 24, y: 88 };
const SIDE_BTNS = [
  { id: "send", label: "SEND", y: 88 },
  { id: "copy", label: "COPY", y: 122 },
  { id: "clear", label: "CLEAR", y: 156 },
] as const;
const SIDE_X = 222;
const SIDE_W = 32;
const SIDE_H = 32;
const TOOLS = [
  { id: "up", y: 3 },
  { id: "down", y: 21 },
  { id: "pen", y: 43 },
  { id: "eraser", y: 61 },
  { id: "thick", y: 83 },
  { id: "thin", y: 101 },
  { id: "kb:roman", y: 123 },
  { id: "kb:accent", y: 139 },
  { id: "kb:symbol", y: 155 },
  { id: "kb:emoji", y: 171 },
] as const;
const TOOL_W = 20;
const TOOL_H = 16;

type LogEntry =
  | { kind: "msg"; from: Member; bmp: InkBitmap; seq: number }
  | { kind: "notice"; text: string; color: number | null };

const PAPER = "#ffffff";
const RULE = "#dfe7ef";
const UI_BG = "#f3f3f3";
const UI_DARK = "#3c3c3c";

function inside(x: number, y: number, r: { x: number; y: number; w: number; h: number }) {
  return x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;
}

export class PictoChatApp implements App {
  readonly id = "pictochat";
  private ctx!: AppContext;
  private mode: "rooms" | "chat" = "rooms";
  private composer = new Composer();
  private kbMode: KeyboardMode = "roman";
  private shift = false;
  private caps = false;
  private log: LogEntry[] = [];
  /** Scroll offset in log entries from the newest (0 = pinned to latest). */
  private scroll = 0;
  private drawing = false;
  private pressed: string | null = null;
  private roomCursor = 0;
  private dirty = true;
  private off: (() => void) | null = null;
  private notice: { text: string; until: number } | null = null;
  private now = 0;

  start(ctx: AppContext) {
    this.ctx = ctx;
    const net = getNet();
    this.off = net.on((e) => this.onNet(e));
    if (net.room !== null) this.enterChat(net.room);
    this.composer.rainbow = false;
  }

  stop() {
    this.off?.();
  }

  private get net() {
    return getNet();
  }

  private me(): Member {
    const p = useStore.getState().profile;
    return this.net.me ?? { id: "local", nickname: p.nickname, color: p.color };
  }

  private enterChat(room: number) {
    this.mode = "chat";
    this.log = [];
    this.scroll = 0;
    const me = this.me();
    this.pushNotice(`Now entering ■: ${me.nickname}`.replace("■", ROOM_NAMES[room]), me.color);
    this.composer.setNameTag(measure(me.nickname) + 6);
    this.composer.clear();
    this.dirty = true;
  }

  private pushNotice(text: string, color: number | null) {
    this.log.push({ kind: "notice", text, color });
    this.trimLog();
  }

  private trimLog() {
    if (this.log.length > 200) this.log.splice(0, this.log.length - 200);
  }

  private onNet(e: NetEvent) {
    switch (e.t) {
      case "joined":
        if (this.mode !== "chat") {
          this.ctx.sound("join");
          this.enterChat(e.room);
        }
        break;
      case "full":
        this.ctx.sound("error");
        this.flash(`Chat Room ${ROOM_NAMES[e.room]} is full.`);
        break;
      case "left":
        this.mode = "rooms";
        break;
      case "member_join":
        this.ctx.sound("join");
        this.pushNotice(`Now entering ${ROOM_NAMES[this.net.room ?? 0]}: ${e.member.nickname}`, e.member.color);
        break;
      case "member_leave":
        this.ctx.sound("leave");
        this.pushNotice(`Now leaving ${ROOM_NAMES[this.net.room ?? 0]}: ${e.member.nickname}`, e.member.color);
        break;
      case "message": {
        const bmp = decodeBitmap(e.msg.data, e.msg.w, e.msg.h);
        if (!bmp) return;
        this.log.push({ kind: "msg", from: e.msg.from, bmp, seq: e.msg.seq });
        this.trimLog();
        if (this.scroll > 0) this.scroll++;
        if (e.msg.from.id !== this.net.me?.id) this.ctx.sound("receive");
        break;
      }
      case "error":
        if (e.code === "rate_limited") this.flash("Please wait a moment.");
        break;
    }
    this.dirty = true;
  }

  private flash(text: string) {
    this.notice = { text, until: this.now + 2500 };
    this.dirty = true;
  }

  // ---- input ---------------------------------------------------------------

  touch(e: TouchEvent) {
    const { x, y } = e;
    if (this.mode === "rooms") {
      if (e.phase !== "down") return;
      for (let i = 0; i < 4; i++) {
        if (inside(x, y, this.roomRect(i))) {
          this.roomCursor = i;
          this.joinRoom(i);
        }
      }
      if (inside(x, y, { x: 4, y: 172, w: 60, h: 16 })) this.quit();
      return;
    }

    // Drawing in the composition box.
    const bx = x - BOX.x;
    const by = y - BOX.y;
    if (e.phase === "down" && inside(x, y, BOX)) {
      this.drawing = true;
      this.composer.strokeStart(bx, by);
      this.dirty = true;
      return;
    }
    if (this.drawing) {
      if (e.phase === "move") this.composer.strokeMove(bx, by);
      else {
        this.composer.strokeMove(bx, by);
        this.composer.strokeEnd();
        this.drawing = false;
      }
      this.dirty = true;
      return;
    }

    if (e.phase === "down") {
      this.pressed = this.hit(x, y);
      if (this.pressed) this.dirty = true;
      return;
    }
    if (e.phase === "up") {
      const released = this.hit(x, y);
      const target = this.pressed;
      this.pressed = null;
      this.dirty = true;
      if (target && released === target) this.activate(target);
    }
  }

  private hit(x: number, y: number): string | null {
    for (const t of TOOLS) if (inside(x, y, { x: 2, y: t.y, w: TOOL_W, h: TOOL_H })) return t.id;
    for (const b of SIDE_BTNS) if (inside(x, y, { x: SIDE_X, y: b.y, w: SIDE_W, h: SIDE_H })) return b.id;
    const k = keyAt(this.kbMode, x - KB.x, y - KB.y, this.shift || this.caps);
    if (k) return "key:" + k;
    return null;
  }

  private activate(id: string) {
    const c = this.composer;
    switch (id) {
      case "send":
        return this.send();
      case "copy":
        return this.copyLatest();
      case "clear":
        this.ctx.sound("back");
        c.clear();
        return;
      case "pen":
      case "eraser":
        c.tool = id;
        this.ctx.sound("tap");
        return;
      case "thick":
      case "thin":
        c.size = id;
        this.ctx.sound("tap");
        return;
      case "up":
        return this.scrollBy(1);
      case "down":
        return this.scrollBy(-1);
    }
    if (id.startsWith("kb:")) {
      this.kbMode = id.slice(3) as KeyboardMode;
      this.ctx.sound("tap");
      return;
    }
    if (id.startsWith("key:")) this.pressKey(id.slice(4));
  }

  private pressKey(k: string) {
    const c = this.composer;
    this.ctx.sound("key");
    if (k === "⇧") this.shift = !this.shift;
    else if (k === "CAPS") this.caps = !this.caps;
    else if (k === "⌫") c.backspace();
    else if (k === "↵") c.newline();
    else if (k === "SPACE") c.type(" ");
    else {
      if (!c.type(k)) this.ctx.sound("error");
      this.shift = false;
    }
  }

  private scrollBy(d: number) {
    const max = Math.max(0, this.log.length - 1);
    const next = Math.max(0, Math.min(max, this.scroll + d));
    if (next !== this.scroll) this.ctx.sound("tap");
    this.scroll = next;
    this.dirty = true;
  }

  private send() {
    const c = this.composer;
    if (c.isEmpty()) {
      this.ctx.sound("error");
      return;
    }
    const bmp = trimToLines(c.snapshot());
    this.net.send(bmp.w, bmp.h, encodeBitmap(bmp));
    this.ctx.sound("send");
    this.scroll = 0;
    c.clear();
  }

  /** COPY: pull the message currently at the bottom of the visible log into the composer. */
  private copyLatest() {
    const visible = this.log.filter((e) => e.kind === "msg");
    const target = this.visibleMessage() ?? visible[visible.length - 1];
    if (!target || target.kind !== "msg") {
      this.ctx.sound("error");
      return;
    }
    this.composer.load(target.bmp);
    this.ctx.sound("select");
  }

  private visibleMessage(): LogEntry | undefined {
    for (let i = this.log.length - 1 - this.scroll; i >= 0; i--) if (this.log[i].kind === "msg") return this.log[i];
    return undefined;
  }

  private joinRoom(i: number) {
    if (this.net.counts[i] >= ROOM_CAPACITY) {
      this.ctx.sound("error");
      this.flash(`Chat Room ${ROOM_NAMES[i]} is full.`);
      return;
    }
    this.ctx.sound("select");
    this.net.join(i);
  }

  private quit() {
    this.ctx.sound("back");
    if (this.mode === "chat") {
      this.net.leave();
      this.mode = "rooms";
      this.dirty = true;
    } else {
      this.ctx.launch("menu");
    }
  }

  button(b: Button, down: boolean) {
    if (!down) return;
    this.dirty = true;
    if (this.mode === "rooms") {
      if (b === "UP") this.roomCursor = (this.roomCursor + 3) % 4;
      else if (b === "DOWN") this.roomCursor = (this.roomCursor + 1) % 4;
      else if (b === "A") this.joinRoom(this.roomCursor);
      else if (b === "B") this.quit();
      return;
    }
    if (b === "UP") this.scrollBy(1);
    else if (b === "DOWN") this.scrollBy(-1);
    else if (b === "L" || b === "A") this.send();
    else if (b === "SELECT") this.quit();
  }

  wantsText() {
    return this.mode === "chat";
  }

  text(ch: string) {
    if (this.mode !== "chat") return;
    if (ch === "\b") this.composer.backspace();
    else if (ch === "\n") this.send();
    else if (!this.composer.type(ch)) this.ctx.sound("error");
    this.dirty = true;
  }

  // ---- rendering ------------------------------------------------------------

  frame(_dt: number, now: number) {
    this.now = now;
    if (this.notice && now > this.notice.until) {
      this.notice = null;
      this.dirty = true;
    }
    if (this.composer.dirty) {
      this.composer.dirty = false;
      this.dirty = true;
    }
    if (!this.dirty) return false;
    this.dirty = false;
    if (this.mode === "rooms") this.renderRooms();
    else this.renderChat();
    return true;
  }

  private roomRect(i: number) {
    return { x: 40, y: 34 + i * 33, w: 176, h: 28 };
  }

  private renderRooms() {
    const { top, bottom } = this.ctx.screens;
    const t = top.ctx;
    top.clear(PAPER);
    stripes(t);
    drawText(t, "PICTOCHAT", 8, 6, UI_DARK);
    drawText(t, "Choose a Chat Room to join.", 8, 170, UI_DARK);
    const net = this.net;
    drawText(t, net.status === "online" ? `Session ${net.session}` : "Searching for Chat Rooms...", 8, 24, "#666");

    const b = bottom.ctx;
    bottom.clear(UI_BG);
    stripes(b);
    for (let i = 0; i < 4; i++) {
      const r = this.roomRect(i);
      const count = net.counts[i] ?? 0;
      const sel = i === this.roomCursor;
      b.fillStyle = sel ? "#ffe38a" : "#fff";
      b.fillRect(r.x, r.y, r.w, r.h);
      b.fillStyle = UI_DARK;
      frame(b, r.x, r.y, r.w, r.h, sel ? "#d28b00" : "#8a8a8a");
      // Room letter tile
      b.fillStyle = ["#2a7bd8", "#2aa84a", "#e0a400", "#d23c3c"][i];
      b.fillRect(r.x + 4, r.y + 4, 20, 20);
      drawText(b, ROOM_NAMES[i], r.x + 10, r.y + 8, "#fff");
      drawText(b, `Chat Room ${ROOM_NAMES[i]}`, r.x + 32, r.y + 8, UI_DARK);
      // Occupancy bars, like signal pips
      drawText(b, `${count}/${ROOM_CAPACITY}`, r.x + r.w - 36, r.y + 8, count >= ROOM_CAPACITY ? "#d00" : UI_DARK);
    }
    b.fillStyle = "#fff";
    b.fillRect(4, 172, 60, 16);
    frame(b, 4, 172, 60, 16, "#8a8a8a");
    drawText(b, "QUIT", 20, 174, UI_DARK);
    if (this.notice) this.renderNotice(b);
  }

  private renderNotice(c: CanvasRenderingContext2D) {
    if (!this.notice) return;
    const w = measure(this.notice.text) + 16;
    const x = Math.round((SCREEN_W - w) / 2);
    c.fillStyle = "#fff";
    c.fillRect(x, 80, w, 24);
    frame(c, x, 80, w, 24, UI_DARK);
    drawText(c, this.notice.text, x + 8, 86, UI_DARK);
  }

  private renderChat() {
    this.renderLog();
    this.renderComposer();
  }

  private renderLog() {
    const { top } = this.ctx.screens;
    const c = top.ctx;
    top.clear(PAPER);
    stripes(c);
    // Newest at the bottom; draw upwards from the scroll anchor.
    let y = SCREEN_H - 2;
    for (let i = this.log.length - 1 - this.scroll; i >= 0 && y > 0; i--) {
      const e = this.log[i];
      if (e.kind === "notice") {
        const h = 14;
        y -= h;
        const col = e.color === null ? UI_DARK : FAVORITE_COLORS[e.color];
        c.fillStyle = "#fff";
        c.fillRect(14, y, SCREEN_W - 28, h - 2);
        frame(c, 14, y, SCREEN_W - 28, h - 2, col);
        drawText(c, e.text, 20, y, UI_DARK);
        y -= 2;
      } else {
        const h = e.bmp.h + 2;
        y -= h;
        drawMessage(c, 14, y, e.from, e.bmp);
        y -= 2;
      }
    }
    // Scroll indicator
    if (this.scroll > 0) {
      c.fillStyle = UI_DARK;
      drawText(c, "▼", SCREEN_W - 10, SCREEN_H - 12, UI_DARK);
    }
  }

  private renderComposer() {
    const { bottom } = this.ctx.screens;
    const c = bottom.ctx;
    bottom.clear(UI_BG);
    stripes(c);
    const me = this.me();
    drawMessage(c, BOX.x - 1, BOX.y - 1, me, this.composer.bitmap, true);

    // Toolbar
    for (const t of TOOLS) {
      const active =
        (t.id === "pen" && this.composer.tool === "pen") ||
        (t.id === "eraser" && this.composer.tool === "eraser") ||
        (t.id === this.composer.size) ||
        t.id === "kb:" + this.kbMode;
      toolButton(c, 2, t.y, TOOL_W, TOOL_H, active || this.pressed === t.id, t.id);
    }
    // Keyboard
    const kb = KEYBOARDS[this.kbMode];
    for (const k of kb.keys(this.shift || this.caps)) {
      const held = this.pressed === "key:" + k.key || (k.key === "⇧" && this.shift) || (k.key === "CAPS" && this.caps);
      c.fillStyle = held ? "#c9d6e4" : "#fff";
      c.fillRect(KB.x + k.x, KB.y + k.y, k.w - 1, k.h - 1);
      frame(c, KB.x + k.x, KB.y + k.y, k.w - 1, k.h - 1, "#9aa6b2");
      const label = k.label ?? k.key;
      drawText(c, label, KB.x + k.x + Math.floor((k.w - measure(label)) / 2), KB.y + k.y + 2, UI_DARK);
    }
    // Send / Copy / Clear
    for (const b of SIDE_BTNS) {
      const held = this.pressed === b.id;
      c.fillStyle = held ? "#c9d6e4" : "#fff";
      c.fillRect(SIDE_X, b.y, SIDE_W, SIDE_H);
      frame(c, SIDE_X, b.y, SIDE_W, SIDE_H, "#7d8a96");
      drawText(c, b.label, SIDE_X + Math.floor((SIDE_W - measure(b.label)) / 2), b.y + 10, UI_DARK);
    }
    if (this.notice) this.renderNotice(c);
  }
}

// ---- drawing helpers ---------------------------------------------------------

function frame(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string) {
  c.fillStyle = color;
  c.fillRect(x, y, w, 1);
  c.fillRect(x, y + h - 1, w, 1);
  c.fillRect(x, y, 1, h);
  c.fillRect(x + w - 1, y, 1, h);
}

function stripes(c: CanvasRenderingContext2D) {
  c.fillStyle = "rgba(0,0,0,0.035)";
  for (let y = 0; y < SCREEN_H; y += 4) c.fillRect(0, y, SCREEN_W, 2);
}

const inkCache = new WeakMap<InkBitmap, HTMLCanvasElement>();

function inkCanvas(bmp: InkBitmap, live: boolean): HTMLCanvasElement {
  let cv = live ? undefined : inkCache.get(bmp);
  if (cv) return cv;
  cv = document.createElement("canvas");
  cv.width = bmp.w;
  cv.height = bmp.h;
  const ctx = cv.getContext("2d")!;
  const img = ctx.createImageData(bmp.w, bmp.h);
  const rgb = INK_COLORS.map((h) => (h === "transparent" ? [0, 0, 0, 0] : [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255]));
  for (let i = 0; i < bmp.px.length; i++) {
    const v = rgb[bmp.px[i]];
    img.data[i * 4] = v[0];
    img.data[i * 4 + 1] = v[1];
    img.data[i * 4 + 2] = v[2];
    img.data[i * 4 + 3] = v[3];
  }
  ctx.putImageData(img, 0, 0);
  if (!live) inkCache.set(bmp, cv);
  return cv;
}

/** A message card: paper, ruled lines, coloured frame + name tag, then ink. */
export function drawMessage(c: CanvasRenderingContext2D, x: number, y: number, from: Member, bmp: InkBitmap, live = false) {
  const col = FAVORITE_COLORS[from.color];
  const w = bmp.w + 2;
  const h = bmp.h + 2;
  c.fillStyle = PAPER;
  c.fillRect(x, y, w, h);
  c.fillStyle = RULE;
  for (let ly = COMPOSE_LINE_H; ly < bmp.h; ly += COMPOSE_LINE_H) c.fillRect(x + 1, y + 1 + ly, bmp.w, 1);
  frame(c, x, y, w, h, col);
  const tagW = measure(from.nickname) + 6;
  c.fillStyle = col;
  c.fillRect(x + 1, y + 1, tagW, COMPOSE_LINE_H - 1);
  c.fillStyle = "#fff";
  c.fillRect(x + 1, y + COMPOSE_LINE_H, tagW, 1);
  drawText(c, from.nickname, x + 4, y + 3, "#fff");
  c.drawImage(inkCanvas(bmp, live), x + 1, y + 1);
}

function toolButton(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, on: boolean, id: string) {
  c.fillStyle = on ? "#ffe38a" : "#fff";
  c.fillRect(x, y, w, h);
  frame(c, x, y, w, h, on ? "#d28b00" : "#9aa6b2");
  c.fillStyle = UI_DARK;
  const cx = x + w / 2;
  const cy = y + h / 2;
  switch (id) {
    case "up":
      for (let i = 0; i < 4; i++) c.fillRect(cx - i, cy - 2 + i, i * 2 + 1, 1);
      break;
    case "down":
      for (let i = 0; i < 4; i++) c.fillRect(cx - i, cy + 1 - i, i * 2 + 1, 1);
      break;
    case "pen":
      for (let i = 0; i < 7; i++) c.fillRect(cx - 3 + i, cy + 3 - i, 2, 1);
      break;
    case "eraser":
      c.fillRect(cx - 4, cy - 2, 8, 5);
      c.fillStyle = "#fff";
      c.fillRect(cx - 3, cy - 1, 3, 3);
      break;
    case "thick":
      c.fillRect(cx - 2, cy - 2, 4, 4);
      break;
    case "thin":
      c.fillRect(cx - 1, cy - 1, 2, 2);
      break;
    default: {
      const label = { "kb:roman": "A", "kb:accent": "Á", "kb:symbol": "#", "kb:emoji": "☺" }[id] ?? "?";
      drawText(c, label, cx - measure(label) / 2, y + 2, UI_DARK);
    }
  }
}
