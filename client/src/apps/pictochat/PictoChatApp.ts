import {
  COMPOSE_H,
  COMPOSE_LINE_H,
  COMPOSE_W,
  FAVORITE_COLORS,
  ROOM_CAPACITY,
  ROOM_NAMES,
  SCREEN_H,
  SCREEN_W,
  decodeBitmap,
  encodeBitmap,
  trimToLines,
  type InkBitmap,
  type Member,
} from "@pictochat/shared";
import type { App, AppContext, Button, TouchEvent } from "../../os/types";
import { FONT_HEIGHT, drawText, glyph, measure } from "../../screens/font";
import { useStore } from "../../store/profile";
import { Composer } from "./composer";
import {
  K_BACK,
  K_CAPS,
  K_DAKUTEN,
  K_ENTER,
  K_HANDAKUTEN,
  K_HIRAGANA,
  K_KATAKANA,
  K_SHIFT,
  K_SMALL,
  K_SPACE,
  KB_H,
  KB_W,
  KEYBOARDS,
  KEYBOARD_MODES,
  SPECIAL_KEYS,
  convertKana,
  keyAt,
  moveCursor,
  type Key,
  type KeyboardMode,
} from "./keyboard";
import { getNet } from "./session";
import type { NetEvent } from "./net";
import {
  PAL,
  InkCanvas,
  button,
  drawMessage,
  frame,
  inkFor,
  label,
  nameTagWidth,
  paperBg,
  roomTile,
  rrect,
  signal,
  tint,
  toolIcon,
  type ButtonState,
} from "./ui";

type Rect = { x: number; y: number; w: number; h: number };

// ---- bottom-screen layout (logical px) ------------------------------------
/** Composition box: outer frame; ink area starts at (x+1, y+1). */
export const BOX: Rect = { x: 24, y: 2, w: COMPOSE_W + 2, h: COMPOSE_H + 2 };
const MEMBER_BAR_X = BOX.x;
const MEMBER_BAR_Y = BOX.y + BOX.h;
const MEMBER_BAR_H = 14;
const MEMBER_MORE: Rect = { x: 198, y: MEMBER_BAR_Y + 1, w: 22, h: 12 };
const PROFILE_CLOSE: Rect = { x: 87, y: 84, w: 82, h: 24 };
/** Keyboard origin (keyboard-local 0,0). */
export const KB = { x: 26, y: MEMBER_BAR_Y + MEMBER_BAR_H + 2 };
const KB_PANEL: Rect = { x: 23, y: KB.y - 2, w: KB_W + 6, h: KB_H + 4 };
const SIDE_X = 223;
const SIDE_W = 31;
export const SIDE_BTNS: readonly { id: string; label: string; r: Rect }[] = [
  { id: "exit", label: "", r: { x: SIDE_X, y: 86, w: SIDE_W, h: 15 } },
  { id: "send", label: "SEND", r: { x: SIDE_X, y: 103, w: SIDE_W, h: 28 } },
  { id: "copy", label: "COPY", r: { x: SIDE_X, y: 133, w: SIDE_W, h: 28 } },
  { id: "clear", label: "CLEAR", r: { x: SIDE_X, y: 163, w: SIDE_W, h: 27 } },
];
const TOOL_X = 2;
const TOOL_W = 20;
const TOOLS: readonly { id: string; y: number; h: number }[] = [
  { id: "up", y: 2, h: 16 },
  { id: "down", y: 19, h: 16 },
  { id: "pen", y: 39, h: 16 },
  { id: "eraser", y: 56, h: 16 },
  { id: "thick", y: 76, h: 13 },
  { id: "thin", y: 90, h: 13 },
  ...KEYBOARD_MODES.map((mode, i) => ({ id: "kb:" + mode, y: 107 + i * 17, h: 16 })),
];
const KB_ICON: Record<KeyboardMode, string> = { roman: "A", accent: "Á", kana: "あ", symbol: "&", emoji: "☺" };

// ---- room-select layout --------------------------------------------------------
export const roomRect = (i: number): Rect => ({ x: 20, y: 30 + i * 37, w: 216, h: 33 });
const ROOM_EXIT: Rect = { x: 222, y: 4, w: 30, h: 19 };

// ---- top-screen layout ---------------------------------------------------------
const STRIP_W = 22; // left info strip: signal, room letter, scroll bar
const LOG_X = 24;
const LOG_TOP = 2;
const LOG_BOTTOM = SCREEN_H - 2;
const SCROLLBAR: Rect = { x: 6, y: 36, w: 10, h: SCREEN_H - 40 };

type LogEntry =
  | { kind: "msg"; from: Member; bmp: InkBitmap; seq: number }
  | { kind: "notice"; verb: "entering" | "leaving" | "birthday"; room: number; who: Member };

/** Scroll animation speed (px per ms), roughly the handheld's 4px/frame. */
const SCROLL_SPEED = 0.24;
/** Deterministic, instant rendering under automation (e2e pixel comparisons). */
const NO_ANIM =
  typeof navigator !== "undefined" &&
  (navigator.webdriver || (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches));

function inside(x: number, y: number, r: Rect) {
  return x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;
}

function entryHeight(e: LogEntry) {
  return e.kind === "msg" ? e.bmp.h + 2 : 13;
}

export class PictoChatApp implements App {
  readonly id = "pictochat";
  private ctx!: AppContext;
  private mode: "rooms" | "chat" = "rooms";
  private chatRoom: number | null = null;
  private composer = new Composer();
  private composerInk: InkCanvas | null = null;
  private kbMode: KeyboardMode = "roman";
  private shift = false;
  private caps = false;
  private katakana = false;
  private memberOffset = 0;
  private profileId: string | null = null;
  private log: LogEntry[] = [];
  /** Entries hidden below the view (0 = pinned to newest). log[len-1-scroll] is the selected entry. */
  private scroll = 0;
  /** Vertical animation offset of the log in px; eases to 0. */
  private animY = 0;
  private drawing = false;
  private pressed: string | null = null;
  /** Key being held / dragged out of the keyboard for drag-and-drop typing. */
  private drag: { key: Key; x: number; y: number; out: boolean } | null = null;
  /** +Control Pad key cursor (index into current page keys), null until the pad is used. */
  private kbCursor: number | null = null;
  private roomCursor = 0;
  private dirty = true;
  private off: (() => void) | null = null;
  private notice: { text: string; until: number } | null = null;
  private now = 0;
  private blink = false;
  private dots = 0;

  start(ctx: AppContext) {
    this.ctx = ctx;
    const net = getNet();
    this.off = net.on((e) => this.onNet(e));
    this.mode = "rooms";
    if (net.room !== null) this.enterChat(net.room);
    this.composer.rainbow = false;
    this.dirty = true;
  }

  stop() {
    this.off?.();
    this.off = null;
  }

  private get net() {
    return getNet();
  }

  /** DSi-family consoles get the rainbow pen (tap the selected pen again). */
  private get rainbowAvailable() {
    const m = useStore.getState().hardware.model;
    return m === "dsi" || m === "dsixl";
  }

  private me(): Member {
    const p = useStore.getState().profile;
    return this.net.me ?? { id: "local", nickname: p.nickname, color: p.color };
  }

  private get profileMember() {
    return this.profileId === null ? undefined : this.net.members.find((member) => member.id === this.profileId);
  }

  private closeProfile() {
    this.profileId = null;
    this.ctx.sound("back");
    this.dirty = true;
  }

  private memberBar() {
    const members = this.net.members;
    const start = Math.min(this.memberOffset, Math.max(0, members.length - 1));
    const chips: { member: Member; rect: Rect }[] = [];
    let x = MEMBER_BAR_X + 2;
    let i = start;
    for (; i < members.length; i++) {
      const member = members[i];
      const w = measure(member.nickname) + 6;
      const end = start > 0 || i + 1 < members.length ? MEMBER_MORE.x - 2 : SIDE_X - 2;
      if (x + w > end) break;
      chips.push({ member, rect: { x, y: MEMBER_BAR_Y + 1, w, h: 12 } });
      x += w + 2;
    }
    const more = i < members.length ? i : start > 0 ? 0 : null;
    return { chips, more };
  }

  private enterChat(room: number, birthday?: boolean) {
    this.cancelTouch();
    this.mode = "chat";
    this.chatRoom = room;
    this.log = [];
    this.scroll = 0;
    this.animY = 0;
    this.kbCursor = null;
    this.memberOffset = 0;
    this.profileId = null;
    this.push({ kind: "notice", verb: "entering", room, who: this.me() });
    if (birthday) this.push({ kind: "notice", verb: "birthday", room, who: this.me() });
    this.composer.setNameTag(nameTagWidth(this.me().nickname) + 1);
    this.composer.clear();
    this.dirty = true;
  }

  private push(e: LogEntry) {
    this.log.push(e);
    if (this.log.length > 200) this.log.splice(0, this.log.length - 200);
    if (this.scroll > 0) this.scroll = Math.min(this.scroll + 1, this.log.length - 1);
    else if (!NO_ANIM) this.animY += entryHeight(e) + 2;
  }

  private onNet(e: NetEvent) {
    const room = this.net.room ?? 0;
    switch (e.t) {
      case "joined":
        if (this.mode !== "chat" || this.chatRoom !== e.room) {
          this.ctx.sound("join");
          this.enterChat(e.room, e.birthday);
        } else {
          this.composer.setNameTag(nameTagWidth(this.me().nickname) + 1);
          if (e.birthday) this.push({ kind: "notice", verb: "birthday", room, who: this.me() });
        }
        break;
      case "full":
        this.ctx.sound("error");
        this.flash("This chat room is full.");
        break;
      case "left":
        this.cancelTouch();
        this.mode = "rooms";
        this.chatRoom = null;
        break;
      case "member_update":
        if (e.member.id === this.net.me?.id) this.composer.setNameTag(nameTagWidth(e.member.nickname) + 1);
        break;
      case "member_join":
        if (this.mode !== "chat") break;
        this.ctx.sound("join");
        this.push({ kind: "notice", verb: "entering", room, who: e.member });
        if (e.birthday) this.push({ kind: "notice", verb: "birthday", room, who: e.member });
        break;
      case "member_leave":
        if (this.mode !== "chat") break;
        if (this.profileId === e.member.id) this.profileId = null;
        this.memberOffset = 0;
        this.ctx.sound("leave");
        this.push({ kind: "notice", verb: "leaving", room, who: e.member });
        break;
      case "message": {
        if (this.mode !== "chat") break;
        const bmp = decodeBitmap(e.msg.data, e.msg.w, e.msg.h);
        if (!bmp) return;
        this.push({ kind: "msg", from: e.msg.from, bmp, seq: e.msg.seq });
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
    this.notice = { text, until: this.now + 2200 };
    this.dirty = true;
  }

  // ---- input ---------------------------------------------------------------

  cancelTouch() {
    this.composer.strokeEnd();
    this.drawing = false;
    this.drag = null;
    this.pressed = null;
    this.dirty = true;
  }

  touch(e: TouchEvent) {
    if (e.phase === "cancel") return this.cancelTouch();
    const { x, y } = e;
    if (this.mode === "rooms") return this.touchRooms(e);
    if (this.profileMember) {
      const overClose = inside(x, y, PROFILE_CLOSE);
      if (e.phase === "down") this.pressed = overClose ? "profile:close" : null;
      if (e.phase === "up") {
        if (overClose && this.pressed === "profile:close") this.closeProfile();
        this.pressed = null;
      }
      this.dirty = true;
      return;
    }

    // Drag-and-drop typing in progress.
    if (this.drag) {
      const d = this.drag;
      d.x = x;
      d.y = y;
      const kx = x - KB.x;
      const ky = y - KB.y;
      if (!d.out && !(kx >= d.key.x && ky >= d.key.y && kx < d.key.x + d.key.w && ky < d.key.y + d.key.h)) {
        d.out = !SPECIAL_KEYS.has(d.key.key);
        if (!d.out) {
          // special keys can't be dragged: cancel the press
          this.drag = null;
          this.pressed = null;
        }
      }
      if (e.phase === "up") {
        if (d.out) {
          if (inside(x, y, BOX) && this.composer.drop(d.key.key, x - BOX.x - 1, y - BOX.y - 1)) {
            this.ctx.sound("key");
            this.afterChar();
          }
        } else if (this.drag) this.pressKey(d.key.key);
        this.drag = null;
        this.pressed = null;
      }
      this.dirty = true;
      return;
    }

    // Drawing in the composition box.
    const bx = x - BOX.x - 1;
    const by = y - BOX.y - 1;
    if (e.phase === "down" && inside(x, y, BOX)) {
      this.drawing = true;
      this.ctx.sound("pen");
      this.composer.strokeStart(bx, by);
      this.dirty = true;
      return;
    }
    if (this.drawing) {
      this.composer.strokeMove(bx, by);
      if (e.phase === "up") {
        this.composer.strokeEnd();
        this.drawing = false;
      }
      this.dirty = true;
      return;
    }

    if (e.phase === "down") {
      const k = keyAt(this.kbMode, x - KB.x, y - KB.y, this.shifted);
      if (k) {
        this.drag = { key: k, x, y, out: false };
        this.pressed = "key:" + k.key;
        this.kbCursor = null;
        this.dirty = true;
        return;
      }
      this.pressed = this.hit(x, y);
      if (this.pressed) this.dirty = true;
      return;
    }
    if (e.phase === "up") {
      const target = this.pressed;
      this.pressed = null;
      this.dirty = true;
      if (target && this.hit(x, y) === target) this.activate(target);
    }
  }

  private touchRooms(e: TouchEvent) {
    const hitId = () => {
      for (let i = 0; i < 4; i++) if (inside(e.x, e.y, roomRect(i))) return "room:" + i;
      return inside(e.x, e.y, ROOM_EXIT) ? "exit" : null;
    };
    if (e.phase === "down") {
      this.pressed = hitId();
      if (this.pressed?.startsWith("room:")) this.roomCursor = +this.pressed.slice(5);
      this.dirty = true;
    } else if (e.phase === "up") {
      const t = this.pressed;
      this.pressed = null;
      this.dirty = true;
      if (!t || hitId() !== t) return;
      if (t === "exit") this.quit();
      else this.joinRoom(+t.slice(5));
    }
  }

  private get shifted() {
    if (this.kbMode === "kana") return this.katakana;
    return KEYBOARDS[this.kbMode].shiftable && (this.shift !== this.caps);
  }

  private hit(x: number, y: number): string | null {
    if (x >= MEMBER_BAR_X && x < SIDE_X && y >= MEMBER_BAR_Y && y < MEMBER_BAR_Y + MEMBER_BAR_H) {
      const { chips, more } = this.memberBar();
      if (more !== null && inside(x, y, MEMBER_MORE)) return "member:more";
      const chip = chips.find(({ rect }) => inside(x, y, rect));
      if (chip) return "member:" + chip.member.id;
    }
    for (const t of TOOLS) if (inside(x, y, { x: TOOL_X, y: t.y, w: TOOL_W, h: t.h })) return t.id;
    for (const b of SIDE_BTNS) if (inside(x, y, b.r)) return b.id;
    return null;
  }

  private activate(id: string) {
    const c = this.composer;
    switch (id) {
      case "member:more":
        this.memberOffset = this.memberBar().more ?? 0;
        this.ctx.sound("tap");
        return;
      case "send":
        return this.send();
      case "copy":
        return this.copy();
      case "clear":
        this.ctx.sound("back");
        c.clear();
        return;
      case "exit":
        return this.quit();
      case "pen":
        if (c.tool === "pen" && this.rainbowAvailable) c.rainbow = !c.rainbow;
        c.tool = "pen";
        this.ctx.sound("tap");
        return;
      case "eraser":
        c.tool = "eraser";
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
    if (id.startsWith("member:")) {
      this.profileId = id.slice(7);
      this.ctx.sound("select");
      return;
    }
    if (id.startsWith("kb:")) {
      const m = id.slice(3) as KeyboardMode;
      if (m !== this.kbMode) {
        this.kbMode = m;
        this.shift = false;
        this.caps = false;
        this.kbCursor = null;
      }
      this.ctx.sound("tap");
    }
  }

  private afterChar() {
    this.shift = false;
  }

  private pressKey(k: string) {
    const c = this.composer;
    let ok = true;
    if (k === K_HIRAGANA || k === K_KATAKANA) this.katakana = k === K_KATAKANA;
    else if (k === K_DAKUTEN || k === K_HANDAKUTEN || k === K_SMALL) ok = c.convertLastKana((ch) => convertKana(ch, k));
    else if (k === K_SHIFT) this.shift = !this.shift;
    else if (k === K_CAPS) {
      this.caps = !this.caps;
      this.shift = false;
    } else if (k === K_BACK) c.backspace();
    else if (k === K_ENTER) ok = c.newline();
    else if (k === K_SPACE) ok = c.type(" ");
    else {
      ok = c.type(k);
      this.afterChar();
    }
    this.ctx.sound(ok ? "key" : "error");
    this.dirty = true;
  }

  private scrollBy(d: number) {
    const max = Math.max(0, this.log.length - 1);
    const next = Math.max(0, Math.min(max, this.scroll + d));
    if (next === this.scroll) {
      this.ctx.sound("error");
      return;
    }
    if (!NO_ANIM) {
      // Ease from the old position: content moves by the height of the entry crossing the bottom edge.
      const crossing = d > 0 ? this.log[this.log.length - 1 - this.scroll] : this.log[this.log.length - 1 - next];
      this.animY += (d > 0 ? -1 : 1) * (entryHeight(crossing) + 2);
    }
    this.ctx.sound("tap");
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
    if (!this.net.send(bmp.w, bmp.h, encodeBitmap(bmp))) {
      this.ctx.sound("error");
      return;
    }
    this.ctx.sound("send");
    this.scroll = 0;
    c.clear();
    this.dirty = true;
  }

  /** The message COPY would take: the highlighted one when scrolled back, else the newest. */
  private copyTarget(): (LogEntry & { kind: "msg" }) | undefined {
    if (this.scroll > 0) {
      const sel = this.log[this.log.length - 1 - this.scroll];
      return sel?.kind === "msg" ? sel : undefined;
    }
    for (let i = this.log.length - 1; i >= 0; i--) {
      const e = this.log[i];
      if (e.kind === "msg") return e;
    }
    return undefined;
  }

  private copy() {
    const target = this.copyTarget();
    if (!target) {
      this.ctx.sound("error");
      return;
    }
    this.composer.load(target.bmp);
    this.ctx.sound("select");
  }

  private joinRoom(i: number) {
    if ((this.net.counts[i] ?? 0) >= ROOM_CAPACITY) {
      this.ctx.sound("error");
      this.flash("This chat room is full.");
      return;
    }
    if (this.net.status !== "online") {
      this.ctx.sound("error");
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
      this.chatRoom = null;
      this.cancelTouch();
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
      if (b === "UP" || b === "DOWN") this.ctx.sound("tap");
      return;
    }
    if (this.profileMember) {
      if (b === "A" || b === "B") this.closeProfile();
      return;
    }
    // +Control Pad and A/B operate the keyboard (manual: "Use the stylus or the
    // +Control Pad and A/B Buttons to select letters").
    const keys = KEYBOARDS[this.kbMode].keys(this.shifted);
    if (b === "UP" || b === "DOWN" || b === "LEFT" || b === "RIGHT") {
      this.kbCursor = this.kbCursor === null ? keys.findIndex((k) => k.key === (this.shifted ? "Q" : "q")) : moveCursor(this.kbMode, this.shifted, this.kbCursor, b);
      if (this.kbCursor < 0) this.kbCursor = 0;
      this.ctx.sound("tap");
    } else if (b === "A") {
      if (this.kbCursor === null) this.kbCursor = 0;
      else {
        const k = keys[this.kbCursor];
        if (k) this.pressKey(k.key);
        this.kbCursor = Math.min(this.kbCursor, KEYBOARDS[this.kbMode].keys(this.shifted).length - 1);
      }
    } else if (b === "B") this.pressKey(K_BACK);
    else if (b === "L" || b === "START") this.send();
    else if (b === "X" && this.kbMode === "kana") this.ctx.sound(this.composer.convertLastKana(convertKana) ? "key" : "error");
    else if (b === "X") this.scrollBy(1);
    else if (b === "Y") this.scrollBy(-1);
    else if (b === "R") this.copy();
  }

  wantsText() {
    return this.mode === "chat" && !this.profileMember;
  }

  text(ch: string) {
    if (!this.wantsText()) return;
    if (ch === "\b") this.pressKey(K_BACK);
    else if (ch === "\n") this.send();
    else {
      if (!this.composer.type(ch)) this.ctx.sound("error");
      else this.ctx.sound("key");
    }
    this.dirty = true;
  }

  // ---- rendering ------------------------------------------------------------

  frame(dt: number, now: number) {
    this.now = now;
    if (this.notice && now > this.notice.until) {
      this.notice = null;
      this.dirty = true;
    }
    if (this.composer.dirty) {
      this.composer.dirty = false;
      this.dirty = true;
    }
    const blink = Math.floor(now / 500) % 2 === 0;
    if (blink !== this.blink && this.mode === "chat") {
      this.blink = blink;
      this.dirty = true;
    }
    const dots = Math.floor(now / 400) % 4;
    if (dots !== this.dots && this.mode === "rooms" && this.net.status !== "online") {
      this.dots = dots;
      this.dirty = true;
    }
    if (this.animY !== 0) {
      const step = Math.max(1, dt * SCROLL_SPEED);
      this.animY = Math.abs(this.animY) <= step ? 0 : this.animY - Math.sign(this.animY) * step;
      this.dirty = true;
    }
    if (!this.dirty) return false;
    this.dirty = false;
    if (this.mode === "rooms") this.renderRooms();
    else {
      this.renderLog();
      this.renderComposer();
    }
    return true;
  }

  // ---- room select -----------------------------------------------------------

  private renderRooms() {
    const { top, bottom } = this.ctx.screens;
    const net = this.net;
    const online = net.status === "online";

    // Top: title card + instructions.
    const t = top.ctx;
    paperBg(t);
    rrect(t, 48, 40, 160, 44, PAL.tealLight, PAL.tealDark);
    t.fillStyle = "#ffffff";
    t.fillRect(49, 41, 158, 1);
    drawTitle(t, 128, 52);
    drawText(t, "Choose a Chat Room to join.", Math.floor((SCREEN_W - measure("Choose a Chat Room to join.")) / 2), 112, PAL.text);
    if (!online) {
      const s = "Searching for Chat Rooms" + ".".repeat(this.dots);
      drawText(t, s, Math.floor((SCREEN_W - measure("Searching for Chat Rooms...")) / 2), 132, PAL.textSoft);
    }
    drawText(t, `Session ${net.session}`, 4, SCREEN_H - 14, PAL.textSoft);

    // Bottom: four room panels with member count and signal icon.
    const b = bottom.ctx;
    paperBg(b);
    b.fillStyle = PAL.panel;
    b.fillRect(0, 0, SCREEN_W, 26);
    b.fillStyle = PAL.panelEdge;
    b.fillRect(0, 26, SCREEN_W, 1);
    drawText(b, "Chat Room", 8, 7, PAL.text);
    const exitState: ButtonState = this.pressed === "exit" ? "down" : "up";
    button(b, ROOM_EXIT.x, ROOM_EXIT.y, ROOM_EXIT.w, ROOM_EXIT.h, exitState);
    toolIcon(b, "exit", ROOM_EXIT.x + 15, ROOM_EXIT.y + 9 + (exitState === "down" ? 1 : 0));

    for (let i = 0; i < 4; i++) {
      const r = roomRect(i);
      const count = online ? (net.counts[i] ?? 0) : 0;
      const full = count >= ROOM_CAPACITY;
      const state: ButtonState = this.pressed === "room:" + i ? "down" : "up";
      button(b, r.x, r.y, r.w, r.h, state);
      if (i === this.roomCursor && state === "up") frame(b, r.x + 1, r.y + 1, r.w - 2, r.h - 2, PAL.teal);
      const dy = state === "down" ? 1 : 0;
      roomTile(b, r.x + 6, r.y + 7 + dy, ROOM_NAMES[i], 18);
      drawText(b, `Chat Room ${ROOM_NAMES[i]}`, r.x + 32, r.y + 10 + dy, PAL.text);
      const cnt = `${count}/${ROOM_CAPACITY}`;
      drawText(b, cnt, r.x + r.w - 26 - measure(cnt), r.y + 10 + dy, full ? PAL.red : PAL.text);
      signal(b, r.x + r.w - 18, r.y + 12 + dy, online ? (count > 0 ? 4 : 3) : (this.dots % 4));
    }
    if (this.notice) this.renderNotice(b);
  }

  private renderNotice(c: CanvasRenderingContext2D) {
    if (!this.notice) return;
    const w = measure(this.notice.text) + 20;
    const x = Math.round((SCREEN_W - w) / 2);
    rrect(c, x, 78, w, 30, PAL.paper, PAL.tealDark);
    frame(c, x + 2, 80, w - 4, 26, PAL.tealLight);
    drawText(c, this.notice.text, x + 10, 87, PAL.text);
  }

  // ---- top screen: chat log ------------------------------------------------------

  private renderLog() {
    const { top } = this.ctx.screens;
    const c = top.ctx;
    const net = this.net;
    paperBg(c);

    // Message display (clipped to the log viewport).
    c.save();
    c.beginPath();
    c.rect(LOG_X, LOG_TOP, SCREEN_W - LOG_X, SCREEN_H - LOG_TOP);
    c.clip();
    let y = LOG_BOTTOM + Math.round(this.animY);
    const sel = this.scroll > 0 ? this.log.length - 1 - this.scroll : -1;
    for (let i = this.log.length - 1 - this.scroll; i >= 0 && y > LOG_TOP; i--) {
      const e = this.log[i];
      const h = entryHeight(e);
      y -= h;
      if (y < SCREEN_H) {
        if (e.kind === "notice") drawNotice(c, LOG_X, y, e);
        else drawMessage(c, LOG_X, y, e.from, e.bmp);
        if (i === sel) {
          // highlighted (selected) entry: double teal frame
          frame(c, LOG_X - 1, y - 1, COMPOSE_W + 4, h + 2, PAL.teal);
          frame(c, LOG_X, y, COMPOSE_W + 2, h, PAL.tealDark);
        }
      }
      y -= 2;
    }
    c.restore();

    // Left strip: signal, room letter, scroll bar.
    c.fillStyle = PAL.panel;
    c.fillRect(0, 0, STRIP_W, SCREEN_H);
    c.fillStyle = PAL.panelEdge;
    c.fillRect(STRIP_W, 0, 1, SCREEN_H);
    signal(c, 5, 3, net.status === "online" ? 4 : net.status === "connecting" ? 1 : 0);
    roomTile(c, 3, 15, ROOM_NAMES[net.room ?? 0], 16);
    const sb = SCROLLBAR;
    rrect(c, sb.x, sb.y, sb.w, sb.h, PAL.paper, PAL.keyEdge);
    const msgIdx: number[] = [];
    for (let i = 0; i < this.log.length; i++) if (this.log[i].kind === "msg") msgIdx.push(i);
    const maxTicks = Math.floor((sb.h - 4) / 3);
    const shown = msgIdx.slice(-maxTicks);
    shown.forEach((li, k) => {
      const e = this.log[li] as LogEntry & { kind: "msg" };
      const ty = sb.y + sb.h - 3 - (shown.length - k) * 3;
      c.fillStyle = FAVORITE_COLORS[e.from.color];
      c.fillRect(sb.x + 2, ty + 1, sb.w - 4, 2);
      if (li === sel) {
        c.fillStyle = PAL.tealDark;
        c.fillRect(sb.x - 4, ty, 2, 4);
        c.fillRect(sb.x - 2, ty + 1, 1, 2);
      }
    });
    const member = this.profileMember;
    if (member) this.renderProfile(c, member);
  }

  private renderProfile(c: CanvasRenderingContext2D, member: Member) {
    const x = LOG_X;
    const y = 68;
    const w = COMPOSE_W + 2;
    const color = FAVORITE_COLORS[member.color];
    rrect(c, x, y, w, 54, PAL.paper, color);
    c.fillStyle = tint(color, 0.65);
    c.fillRect(x + 1, y + 1, w - 2, 15);
    drawText(c, member.nickname, x + 6, y + 2, inkFor(member.color));

    const message = this.net.isMuted(member.id) ? "" : member.message ?? "";
    let line = "";
    let lineY = y + 19;
    for (const ch of message) {
      if (measure(line + ch) > w - 12) {
        drawText(c, line.trimEnd(), x + 6, lineY, PAL.text);
        lineY += FONT_HEIGHT;
        line = "";
      }
      line += !line && ch === " " ? "" : ch;
    }
    drawText(c, line, x + 6, lineY, PAL.text);
  }

  private renderMemberBar(c: CanvasRenderingContext2D) {
    c.fillStyle = PAL.panel;
    c.fillRect(MEMBER_BAR_X, MEMBER_BAR_Y, SIDE_X - MEMBER_BAR_X - 1, MEMBER_BAR_H);
    c.fillStyle = PAL.panelEdge;
    c.fillRect(MEMBER_BAR_X, MEMBER_BAR_Y, SIDE_X - MEMBER_BAR_X - 1, 1);
    const { chips, more } = this.memberBar();
    for (const { member, rect: { x, y, w, h } } of chips) {
      const color = FAVORITE_COLORS[member.color];
      const selected = this.profileId === member.id || this.pressed === "member:" + member.id;
      rrect(c, x, y, w, h, tint(color, selected ? 0.38 : 0.68), color);
      drawText(c, member.nickname, x + 3, y, inkFor(member.color));
    }
    if (more !== null) {
      const { x, y, w, h } = MEMBER_MORE;
      const state = this.pressed === "member:more" ? "down" : "up";
      button(c, x, y, w, h, state);
      label(c, more === 0 ? "←" : "→", x, y, w, h, state);
    }
  }

  // ---- bottom screen: composer ---------------------------------------------------

  private renderComposer() {
    const { bottom } = this.ctx.screens;
    const c = bottom.ctx;
    const comp = this.composer;
    paperBg(c);
    this.renderMemberBar(c);

    // Tool column.
    c.fillStyle = PAL.panel;
    c.fillRect(0, 0, 23, SCREEN_H);
    c.fillStyle = PAL.panelEdge;
    c.fillRect(23, 0, 1, SCREEN_H);
    c.fillRect(2, 37, 20, 1);
    c.fillRect(2, 105, 20, 1);
    for (const t of TOOLS) {
      const on =
        (t.id === "pen" && comp.tool === "pen") ||
        (t.id === "eraser" && comp.tool === "eraser") ||
        t.id === comp.size ||
        t.id === "kb:" + this.kbMode;
      const state: ButtonState = this.pressed === t.id ? "down" : on ? "on" : "up";
      button(c, TOOL_X, t.y, TOOL_W, t.h, state);
      const cx = TOOL_X + 10;
      const cy = t.y + Math.floor(t.h / 2) + (state === "down" ? 1 : 0);
      if (t.id.startsWith("kb:")) label(c, KB_ICON[t.id.slice(3) as KeyboardMode], TOOL_X, t.y, TOOL_W, t.h, state);
      else toolIcon(c, t.id, cx, cy, t.id === "pen" && comp.rainbow);
    }

    // Composition box.
    const me = this.me();
    this.composerInk ??= new InkCanvas(comp.bitmap.w, comp.bitmap.h);
    if (comp.inkDirty) {
      this.composerInk.update(comp.bitmap);
      comp.inkDirty = false;
    }
    drawMessage(c, BOX.x, BOX.y, me, comp.bitmap, this.composerInk.canvas);
    if (this.blink && !this.drawing && !this.drag?.out) {
      c.fillStyle = PAL.teal;
      c.fillRect(BOX.x + 1 + comp.cursorX - 1, BOX.y + 1 + comp.cursorLine * COMPOSE_LINE_H + 2, 1, 12);
    }

    // Keyboard.
    rrect(c, KB_PANEL.x, KB_PANEL.y, KB_PANEL.w, KB_PANEL.h, PAL.panel, PAL.panelEdge);
    const keys = KEYBOARDS[this.kbMode].keys(this.shifted);
    keys.forEach((k, i) => {
      const held =
        this.pressed === "key:" + k.key ||
        (k.key === K_SHIFT && this.shift) ||
        (k.key === K_CAPS && this.caps) ||
        (k.key === K_HIRAGANA && !this.katakana) ||
        (k.key === K_KATAKANA && this.katakana);
      const state: ButtonState = this.pressed === "key:" + k.key ? "down" : held ? "on" : "up";
      const x = KB.x + k.x;
      const y = KB.y + k.y;
      button(c, x, y + 1, k.w - 1, k.h - 2, state);
      if (this.kbCursor === i) frame(c, x - 1, y, k.w + 1, k.h, PAL.tealDark);
      label(c, k.label ?? k.key, x, y + 1, k.w - 1, k.h - 2, state);
    });

    // Exit / SEND / COPY / CLEAR.
    for (const b of SIDE_BTNS) {
      const state: ButtonState = this.pressed === b.id ? "down" : "up";
      button(c, b.r.x, b.r.y, b.r.w, b.r.h, state);
      if (b.id === "exit") toolIcon(c, "exit", b.r.x + 15, b.r.y + 7 + (state === "down" ? 1 : 0));
      else label(c, b.label, b.r.x, b.r.y, b.r.w, b.r.h, state);
    }

    // Character being dragged out of the keyboard.
    if (this.drag?.out) {
      const g = glyph(this.drag.key.key);
      const gx = Math.round(this.drag.x - g.w / 2);
      const gy = Math.round(this.drag.y - g.h / 2);
      rrect(c, gx - 2, gy - 1, g.w + 4, g.h + 2, PAL.tealLight, PAL.tealDark);
      drawText(c, this.drag.key.key, gx, gy, PAL.text);
    }
    if (this.notice) this.renderNotice(c);
    if (this.profileMember) {
      const { x, y, w, h } = PROFILE_CLOSE;
      const state = this.pressed === "profile:close" ? "down" : "up";
      button(c, x, y, w, h, state);
      label(c, "Close", x, y, w, h, state);
    }
  }
}

// ---- helpers -------------------------------------------------------------------

/** Room entry, exit and birthday system banners. */
function drawNotice(c: CanvasRenderingContext2D, x: number, y: number, e: LogEntry & { kind: "notice" }) {
  const col = FAVORITE_COLORS[e.who.color];
  const w = COMPOSE_W + 2;
  rrect(c, x, y, w, 13, tint(col, 0.85), col);
  if (e.verb === "birthday") {
    const cx = drawText(c, "Happy birthday, ", x + 4, y, PAL.text);
    drawText(c, e.who.nickname + "!", cx, y, inkFor(e.who.color));
    return;
  }
  let cx = drawText(c, e.verb === "entering" ? "Now entering" : "Now leaving", x + 4, y, PAL.text);
  roomTile(c, cx + 1, y + 1, ROOM_NAMES[e.room]);
  cx = drawText(c, ":", cx + 14, y, PAL.text);
  drawText(c, e.who.nickname, cx + 3, y, inkFor(e.who.color));
}

/** "PictoChat" title with a pencil scribble underline (original artwork, not the trademark logo). */
function drawTitle(c: CanvasRenderingContext2D, cx: number, y: number) {
  const s = "PictoChat";
  // double-strike for a bold title
  const x = Math.floor(cx - (measure(s) + 1) / 2);
  drawText(c, s, x, y, PAL.tealDark);
  drawText(c, s, x + 1, y, PAL.tealDark);
  c.fillStyle = PAL.teal;
  for (let i = 0; i < measure(s) + 1; i++) c.fillRect(x + i, y + 14 + (Math.floor(i / 3) % 2), 1, 1);
}
