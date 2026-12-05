import {
  COMPOSE_LINE_H,
  COMPOSE_W,
  FAVORITE_COLORS,
  INK_RAINBOW_FIRST,
  ROOM_CAPACITY,
  ROOM_COUNT,
  ROOM_NAMES,
  SCREEN_H,
  SCREEN_W,
  cloneBitmap,
  decodeBitmap,
  encodeBitmap,
  sanitizeDrawingDescription,
  trimToLines,
  type InkBitmap,
  type Member,
} from "@dualscreen/shared";
import { CHAT_NAME } from "../../brand";
import { ScreenChange, type App, type AppContext, type Button, type TouchEvent } from "../../os/types";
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
  KEYBOARDS,
  KEYBOARD_MODES,
  SPECIAL_KEYS,
  convertKana,
  keyAt,
  moveCursor,
  type Key,
  type KeyboardMode,
} from "./keyboard";
import {
  BOX,
  INK_AREA,
  KB,
  KB_PANEL,
  MEMBER_CHIPS,
  MEMBER_HEADER,
  MEMBER_MORE,
  PROFILE_CLOSE,
  ROOM_EXIT,
  ROOM_PAGE,
  SIDE_BTNS,
  TOOLS,
  TOOL_COLUMN,
  TOOL_DIVIDERS,
  roomRect,
  type Rect,
} from "./layout";
import { currentNet, getNet } from "./session";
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

export interface DrawingCard {
  from: Pick<Member, "nickname" | "color">;
  bmp: InkBitmap;
}

export interface ScrapbookSelection {
  draft?: DrawingCard;
  message?: DrawingCard;
}

const KB_ICON: Record<KeyboardMode, string> = { roman: "A", accent: "Á", kana: "あ", symbol: "&", emoji: "☺" };

// ---- top-screen layout ---------------------------------------------------------
const STRIP_W = 22; // left info strip: signal, room letter, scroll bar
const LOG_X = 24;
const LOG_TOP = 2;
const LOG_BOTTOM = SCREEN_H - 2;
const SCROLLBAR: Rect = { x: 6, y: 36, w: 10, h: SCREEN_H - 40 };

type LogEntry =
  | { kind: "msg"; from: Member; bmp: InkBitmap; seq: number; description?: string }
  | { kind: "notice"; verb: "entering" | "leaving" | "birthday"; room: number; who: Member };

/** Scroll animation speed (px per ms), roughly the handheld's 4px/frame. */
const SCROLL_SPEED = 0.24;
const SELECT_HOLD_MS = 500;
const FLIP_FRAME_MS = 150;

function inside(x: number, y: number, r: Rect) {
  return x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;
}

function entryHeight(e: LogEntry) {
  return e.kind === "msg" ? e.bmp.h + 2 : 13;
}

export class PictureChatApp implements App {
  readonly id = "picturechat";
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
  /** The media query updates as the browser preference changes. */
  private readonly motionPreference = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : undefined;
  /** Vertical animation offset of the log in px; eases to 0. */
  private animY = 0;
  private drawing = false;
  /** Throttle for the pencil/eraser scratch sound while the stylus moves. */
  private scratch = { t: 0, x: 0, y: 0 };
  private pressed: string | null = null;
  /** Key being held / dragged out of the keyboard for drag-and-drop typing. */
  private drag: { key: Key; x: number; y: number; out: boolean } | null = null;
  /** +Control Pad key cursor (index into current page keys), null until the pad is used. */
  private kbCursor: number | null = null;
  private selectHoldUntil: number | null = null;
  private heldShoulders = new Set<Button>();
  private flipAt = 0;
  private roomCursor = 0;
  private dirty: ScreenChange = ScreenChange.Both;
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
    this.dirty = ScreenChange.Both;
  }

  stop() {
    this.off?.();
    this.off = null;
    // A queued room choice belongs to this visit to the room list.
    if (this.mode === "rooms") currentNet()?.leave();
  }

  private get net() {
    return getNet();
  }

  private get roomPageStart() {
    return this.roomCursor < 4 ? 0 : 4;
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
    this.dirty = ScreenChange.Both;
  }

  private memberBar() {
    const members = this.net.members;
    const start = Math.min(this.memberOffset, Math.max(0, members.length - 1));
    const chips: { member: Member; rect: Rect }[] = [];
    let x = MEMBER_CHIPS.x;
    let i = start;
    for (; i < members.length; i++) {
      const member = members[i];
      const w = measure(member.nickname) + 6;
      const end = start > 0 || i + 1 < members.length ? MEMBER_MORE.x - 2 : MEMBER_CHIPS.x + MEMBER_CHIPS.w;
      if (x + w > end) break;
      chips.push({ member, rect: { x, y: MEMBER_CHIPS.y, w, h: MEMBER_CHIPS.h } });
      x += w + 2;
    }
    const more = i < members.length ? i : start > 0 ? 0 : null;
    return { chips, more };
  }

  /**
   * Paper-scratch feedback while drawing: at most every 45 ms and only after
   * the stylus has actually travelled, so a still pen stays silent.
   */
  private scratchSound(x: number, y: number) {
    const now = performance.now();
    const moved = Math.hypot(x - this.scratch.x, y - this.scratch.y);
    if (now - this.scratch.t < 45 || moved < 3) return;
    this.scratch = { t: now, x, y };
    this.ctx.sound(this.composer.tool === "eraser" ? "erase" : "scribble");
  }

  private enterChat(room: number, birthday?: boolean) {
    this.cancelTouch();
    this.cancelShortcuts();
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
    this.dirty = ScreenChange.Both;
  }

  private push(e: LogEntry) {
    this.log.push(e);
    if (this.log.length > 200) this.log.splice(0, this.log.length - 200);
    if (this.scroll > 0) this.scroll = Math.min(this.scroll + 1, this.log.length - 1);
    else if (!this.motionPreference?.matches) this.animY += entryHeight(e) + 2;
  }

  private onNet(e: NetEvent) {
    const room = this.net.room ?? 0;
    switch (e.t) {
      case "joined":
        if (this.mode !== "chat" || this.chatRoom !== e.room) {
          this.ctx.sound(e.birthday ? "birthday" : "enter");
          this.enterChat(e.room, e.birthday);
        } else {
          this.composer.setNameTag(nameTagWidth(this.me().nickname) + 1);
          if (e.birthday) {
            this.ctx.sound("birthday");
            this.push({ kind: "notice", verb: "birthday", room, who: this.me() });
          }
        }
        break;
      case "full":
        this.ctx.sound("error");
        this.flash("This chat room is full.");
        break;
      case "left":
        this.cancelTouch();
        this.cancelShortcuts();
        this.mode = "rooms";
        this.chatRoom = null;
        break;
      case "member_update":
        if (e.member.id === this.net.me?.id) this.composer.setNameTag(nameTagWidth(e.member.nickname) + 1);
        break;
      case "member_join":
        if (this.mode !== "chat") break;
        this.ctx.sound(e.birthday ? "birthday" : "join");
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
        this.push({ kind: "msg", from: e.msg.from, bmp, seq: e.msg.seq, description: e.msg.description });
        if (e.msg.from.id !== this.net.me?.id) this.ctx.sound(hasRainbowInk(bmp) ? "receiveRainbow" : "receive");
        break;
      }
      case "error":
        if (e.code === "rate_limited") this.flash("Please wait a moment.");
        break;
    }
    // The log and signal live on top; member chips and connection status can change below.
    this.dirty = ScreenChange.Both;
  }

  private flash(text: string) {
    this.notice = { text, until: this.now + 2200 };
    this.dirty |= ScreenChange.Bottom;
  }

  // ---- input ---------------------------------------------------------------

  private cancelShortcuts() {
    this.selectHoldUntil = null;
    this.heldShoulders.clear();
  }

  cancelTouch() {
    this.composer.strokeEnd();
    this.drawing = false;
    this.drag = null;
    this.pressed = null;
    this.dirty |= ScreenChange.Bottom;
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
      this.dirty |= ScreenChange.Bottom;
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
          if (inside(x, y, BOX) && this.composer.drop(d.key.key, x - INK_AREA.x, y - INK_AREA.y)) {
            this.ctx.sound("drop");
            this.afterChar();
          }
        } else if (this.drag) this.pressKey(d.key.key);
        this.drag = null;
        this.pressed = null;
      }
      this.dirty |= ScreenChange.Bottom;
      return;
    }

    // Drawing in the composition box.
    const bx = x - INK_AREA.x;
    const by = y - INK_AREA.y;
    if (e.phase === "down" && inside(x, y, BOX)) {
      this.drawing = true;
      this.scratch = { t: performance.now(), x, y };
      this.ctx.sound(this.composer.tool === "eraser" ? "erase" : "pen");
      this.composer.strokeStart(bx, by);
      this.dirty |= ScreenChange.Bottom;
      return;
    }
    if (this.drawing) {
      this.composer.strokeMove(bx, by);
      this.scratchSound(x, y);
      if (e.phase === "up") {
        this.composer.strokeEnd();
        this.drawing = false;
      }
      this.dirty |= ScreenChange.Bottom;
      return;
    }

    if (e.phase === "down") {
      const k = keyAt(this.kbMode, x - KB.x, y - KB.y, this.shifted);
      if (k) {
        this.drag = { key: k, x, y, out: false };
        this.pressed = "key:" + k.key;
        this.kbCursor = null;
        this.dirty |= ScreenChange.Bottom;
        return;
      }
      this.pressed = this.hit(x, y);
      if (this.pressed) this.dirty |= ScreenChange.Bottom;
      return;
    }
    if (e.phase === "up") {
      const target = this.pressed;
      this.pressed = null;
      this.dirty |= ScreenChange.Bottom;
      if (target && this.hit(x, y) === target) this.activate(target);
    }
  }

  private touchRooms(e: TouchEvent) {
    const hitId = () => {
      for (let i = 0; i < 4; i++) if (inside(e.x, e.y, roomRect(i))) return "room:" + (this.roomPageStart + i);
      if (inside(e.x, e.y, ROOM_PAGE)) return "page";
      return inside(e.x, e.y, ROOM_EXIT) ? "exit" : null;
    };
    if (e.phase === "down") {
      this.pressed = hitId();
      if (this.pressed?.startsWith("room:")) this.roomCursor = +this.pressed.slice(5);
      this.dirty |= ScreenChange.Bottom;
    } else if (e.phase === "up") {
      const t = this.pressed;
      this.pressed = null;
      this.dirty |= ScreenChange.Bottom;
      if (!t || hitId() !== t) return;
      if (t === "exit") this.quit();
      else if (t === "page") this.roomCursor = this.roomPageStart === 0 ? 4 : 0;
      else this.joinRoom(+t.slice(5));
    }
  }

  private get shifted() {
    if (this.kbMode === "kana") return this.katakana;
    return KEYBOARDS[this.kbMode].shiftable && (this.shift !== this.caps);
  }

  private hit(x: number, y: number): string | null {
    if (inside(x, y, MEMBER_CHIPS)) {
      const { chips, more } = this.memberBar();
      if (more !== null && inside(x, y, MEMBER_MORE)) return "member:more";
      const chip = chips.find(({ rect }) => inside(x, y, rect));
      if (chip) return "member:" + chip.member.id;
    }
    for (const t of TOOLS) if (inside(x, y, t.r)) return t.id;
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
        this.ctx.sound("clear");
        c.clear();
        return;
      case "exit":
        return this.quit();
      case "pen":
        c.rainbow = !c.rainbow;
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
      this.cancelShortcuts();
      this.profileId = id.slice(7);
      this.ctx.sound("select");
      this.dirty = ScreenChange.Both;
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
    this.dirty |= ScreenChange.Bottom;
  }

  private scrollBy(d: number, animate = !this.motionPreference?.matches) {
    const max = Math.max(0, this.log.length - 1);
    const next = Math.max(0, Math.min(max, this.scroll + d));
    if (next === this.scroll) {
      this.ctx.sound("error");
      return;
    }
    if (animate) {
      // Ease from the old position: content moves by the height of the entry crossing the bottom edge.
      const crossing = d > 0 ? this.log[this.log.length - 1 - this.scroll] : this.log[this.log.length - 1 - next];
      this.animY += (d > 0 ? -1 : 1) * (entryHeight(crossing) + 2);
    } else this.animY = 0;
    this.ctx.sound("scroll");
    this.scroll = next;
    this.dirty |= ScreenChange.Top;
  }

  private sendComposer(c: Composer, description?: string) {
    if (c.isEmpty()) {
      this.ctx.sound("error");
      return false;
    }
    const bmp = trimToLines(c.snapshot());
    const spoken = description ?? sanitizeDrawingDescription(c.typedDescription()) ?? undefined;
    if (!this.net.send(bmp.w, bmp.h, encodeBitmap(bmp), spoken || undefined)) {
      this.ctx.sound("error");
      return false;
    }
    this.ctx.sound("send");
    if (this.scroll !== 0) this.dirty |= ScreenChange.Top;
    this.scroll = 0;
    c.clear();
    this.dirty |= ScreenChange.Bottom;
    return true;
  }

  private send() {
    return this.sendComposer(this.composer);
  }

  sendTextMessage(message: string): "sent" | "full" | "unavailable" {
    const draft = new Composer();
    draft.setNameTag(nameTagWidth(this.me().nickname) + 1);
    for (const letter of message) if (!draft.type(letter)) return "full";
    return this.sendComposer(draft, message) ? "sent" : "unavailable";
  }

  sendDescribedDrawing(description: string): "sent" | "empty" | "unavailable" {
    if (this.composer.isEmpty()) return "empty";
    return this.sendComposer(this.composer, description || undefined) ? "sent" : "unavailable";
  }

  chatControls(action: "pen" | "eraser" | "thick" | "thin" | "copy" | "clear") {
    this.dirty |= ScreenChange.Bottom;
    if (action === "copy") return this.copy();
    this.activate(action);
    return true;
  }

  get activeRoom() {
    return this.chatRoom;
  }

  get drawingTool() {
    const { tool, size, rainbow } = this.composer;
    return { tool, size, rainbow };
  }

  *recentMessages() {
    for (const entry of this.log) if (entry.kind === "msg") yield entry;
  }

  /** COPY takes the lowest visible drawing. A room notice does not contain ink. */
  private copyTarget(): (LogEntry & { kind: "msg" }) | undefined {
    let y = LOG_BOTTOM;
    for (let i = this.log.length - 1 - this.scroll; i >= 0 && y > LOG_TOP; i--) {
      const e = this.log[i];
      if (e.kind === "msg") return e;
      y -= entryHeight(e) + 2;
    }
    return undefined;
  }

  /** Capture the draft and COPY target for the external scrapbook. */
  scrapbookSelection(): ScrapbookSelection {
    if (this.mode !== "chat") return {};
    const selection: ScrapbookSelection = {};
    if (!this.composer.isEmpty()) {
      const { nickname, color } = this.me();
      selection.draft = { from: { nickname, color }, bmp: trimToLines(this.composer.bitmap) };
    }
    const target = this.copyTarget();
    if (target) {
      const { nickname, color } = target.from;
      selection.message = { from: { nickname, color }, bmp: cloneBitmap(target.bmp) };
    }
    return selection;
  }

  private copy() {
    const target = this.copyTarget();
    if (!target) {
      this.ctx.sound("error");
      return false;
    }
    if (!this.composer.load(target.bmp)) {
      this.ctx.sound("error");
      this.flash("Copy needs more room.");
      return;
    }
    this.ctx.sound("copy");
    return true;
  }

  joinRoom(i: number) {
    const net = this.net;
    if (net.status === "online" && (net.counts[i] ?? 0) >= ROOM_CAPACITY) {
      this.ctx.sound("error");
      this.flash("This chat room is full.");
      return false;
    }
    this.ctx.sound("select");
    // ChatNet sends the latest room choice after the server welcomes us.
    net.join(i);
    return true;
  }

  quit() {
    this.ctx.sound("back");
    if (this.mode === "chat") {
      this.net.leave();
      this.mode = "rooms";
      this.chatRoom = null;
      this.cancelTouch();
      this.cancelShortcuts();
      this.dirty = ScreenChange.Both;
    } else {
      this.ctx.launch("menu");
    }
  }

  button(b: Button, down: boolean, cancelled = false) {
    if (!down) {
      if (b === "L" || b === "R") this.heldShoulders.delete(b);
      if (b === "SELECT" && this.selectHoldUntil !== null) {
        const held = performance.now() >= this.selectHoldUntil;
        this.selectHoldUntil = null;
        if (!cancelled) this.activate(held ? "clear" : "copy");
      }
      return;
    }
    this.dirty |= ScreenChange.Bottom;
    if (this.mode === "rooms") {
      if (b === "UP") this.roomCursor = (this.roomCursor + ROOM_COUNT - 1) % ROOM_COUNT;
      else if (b === "DOWN") this.roomCursor = (this.roomCursor + 1) % ROOM_COUNT;
      else if (b === "LEFT" || b === "RIGHT") this.roomCursor = (this.roomCursor + 4) % ROOM_COUNT;
      else if (b === "A") this.joinRoom(this.roomCursor);
      else if (b === "B") this.quit();
      if (b === "UP" || b === "DOWN") this.ctx.sound("tap");
      return;
    }
    if (this.profileMember) {
      if (b === "A" || b === "B") this.closeProfile();
      return;
    }
    // The D-pad and A/B operate the on-screen keyboard.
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
    else if (b === "X") {
      if (this.kbMode === "kana") this.ctx.sound(this.composer.convertLastKana(convertKana) ? "key" : "error");
      else if (this.kbMode === "roman") this.pressKey(this.shift || this.caps ? K_CAPS : K_SHIFT);
    } else if (b === "Y") {
      const index = KEYBOARD_MODES.indexOf(this.kbMode);
      this.activate(`kb:${KEYBOARD_MODES[(index + 1) % KEYBOARD_MODES.length]}`);
    } else if (b === "L" || b === "R") {
      this.heldShoulders.add(b);
      if (this.heldShoulders.size === 2) this.flipAt = performance.now() + FLIP_FRAME_MS;
      else this.scrollBy(b === "R" ? 1 : -1);
    } else if (b === "START") this.send();
    else if (b === "SELECT") this.selectHoldUntil = performance.now() + SELECT_HOLD_MS;
  }

  wantsText() {
    return this.mode === "chat" && !this.profileMember;
  }

  text(ch: string) {
    if (!this.wantsText()) return;
    if (ch === "\b") this.pressKey(K_BACK);
    else if (ch === "\n") this.send();
    else if (ch === "\x1b") this.quit();
    else {
      if (!this.composer.type(ch)) this.ctx.sound("error");
      else this.ctx.sound("key");
    }
    this.dirty |= ScreenChange.Bottom;
  }

  // ---- rendering ------------------------------------------------------------

  frame(dt: number, now: number) {
    this.now = now;
    const flipping = this.heldShoulders.size === 2 && this.scroll > 0;
    if (this.selectHoldUntil !== null || flipping) {
      // Flat and 3D views use different frame clocks. Input shares a monotonic clock.
      const inputNow = performance.now();
      if (this.selectHoldUntil !== null && inputNow >= this.selectHoldUntil) {
        this.selectHoldUntil = null;
        this.activate("clear");
      }
      if (flipping && inputNow >= this.flipAt) {
        this.flipAt = inputNow + FLIP_FRAME_MS;
        this.scrollBy(-1, false);
      }
    }
    if (this.notice && now > this.notice.until) {
      this.notice = null;
      this.dirty |= ScreenChange.Bottom;
    }
    if (this.composer.dirty) {
      this.composer.dirty = false;
      this.dirty |= ScreenChange.Bottom;
    }
    const blink = Math.floor(now / 500) % 2 === 0;
    if (blink !== this.blink && this.mode === "chat") {
      this.blink = blink;
      this.dirty |= ScreenChange.Bottom;
    }
    const dots = Math.floor(now / 400) % 4;
    if (dots !== this.dots && this.mode === "rooms" && this.net.status !== "online") {
      this.dots = dots;
      this.dirty = ScreenChange.Both;
    }
    if (this.animY !== 0) {
      const step = Math.max(1, dt * SCROLL_SPEED);
      const settled = this.motionPreference?.matches || Math.abs(this.animY) <= step;
      this.animY = settled ? 0 : this.animY - Math.sign(this.animY) * step;
      this.dirty |= ScreenChange.Top;
    }
    const dirty = this.dirty;
    this.dirty = ScreenChange.None;
    if (this.mode === "rooms") {
      if (dirty & ScreenChange.Top) this.renderRoomsTop();
      if (dirty & ScreenChange.Bottom) this.renderRoomsBottom();
    } else {
      if (dirty & ScreenChange.Top) this.renderLog();
      if (dirty & ScreenChange.Bottom) this.renderComposer();
    }
    return dirty;
  }

  // ---- room select -----------------------------------------------------------

  private renderRoomsTop() {
    const { top } = this.ctx.screens;
    const net = this.net;

    // Top: title card + instructions.
    const t = top.ctx;
    paperBg(t);
    rrect(t, 48, 40, 160, 44, PAL.tealLight, PAL.tealDark);
    t.fillStyle = "#ffffff";
    t.fillRect(49, 41, 158, 1);
    drawTitle(t, 128, 52);
    drawText(t, "Choose a Chat Room to join.", Math.floor((SCREEN_W - measure("Choose a Chat Room to join.")) / 2), 112, PAL.text);
    if (net.status !== "online") {
      const s = "Searching for Chat Rooms" + ".".repeat(this.dots);
      drawText(t, s, Math.floor((SCREEN_W - measure("Searching for Chat Rooms...")) / 2), 132, PAL.textSoft);
    }
    drawText(t, `Session ${net.session}`, 4, SCREEN_H - 14, PAL.textSoft);
  }

  private renderRoomsBottom() {
    const { bottom } = this.ctx.screens;
    const net = this.net;
    const online = net.status === "online";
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

    const pageState: ButtonState = this.pressed === "page" ? "down" : "up";
    button(b, ROOM_PAGE.x, ROOM_PAGE.y, ROOM_PAGE.w, ROOM_PAGE.h, pageState);
    drawText(b, this.roomPageStart === 0 ? "E-H >" : "< A-D", ROOM_PAGE.x + 7, ROOM_PAGE.y + 4, PAL.text);

    for (let i = this.roomPageStart; i < this.roomPageStart + 4; i++) {
      const r = roomRect(i - this.roomPageStart);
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
    const selectedDrawing = this.scroll > 0 ? this.copyTarget() : undefined;
    for (let i = this.log.length - 1 - this.scroll; i >= 0 && y > LOG_TOP; i--) {
      const e = this.log[i];
      const h = entryHeight(e);
      y -= h;
      if (y < SCREEN_H) {
        if (e.kind === "notice") drawNotice(c, LOG_X, y, e);
        else drawMessage(c, LOG_X, y, e.from, e.bmp);
        if (e === selectedDrawing) {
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
      if (e === selectedDrawing) {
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
    const { x, y, w, h } = MEMBER_HEADER;
    c.fillStyle = PAL.panel;
    c.fillRect(x, y, w, h);
    c.fillStyle = PAL.panelEdge;
    c.fillRect(x, y + h - 1, w, 1);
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
    const column = TOOL_COLUMN;
    c.fillStyle = PAL.panel;
    c.fillRect(column.x, column.y, column.w, column.h);
    c.fillStyle = PAL.panelEdge;
    c.fillRect(column.x + column.w - 1, column.y, 1, column.h);
    for (const { x, y, w, h } of TOOL_DIVIDERS) c.fillRect(x, y, w, h);
    for (const t of TOOLS) {
      const { x, y, w, h } = t.r;
      const on =
        (t.id === "pen" && comp.tool === "pen") ||
        (t.id === "eraser" && comp.tool === "eraser") ||
        t.id === comp.size ||
        t.id === "kb:" + this.kbMode;
      const state: ButtonState = this.pressed === t.id ? "down" : on ? "on" : "up";
      button(c, x, y, w, h, state);
      const cx = x + Math.floor(w / 2);
      const cy = y + Math.floor(h / 2) + (state === "down" ? 1 : 0);
      if (t.id.startsWith("kb:")) label(c, KB_ICON[t.id.slice(3) as KeyboardMode], x, y, w, h, state);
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
      c.fillRect(INK_AREA.x + comp.cursorX - 1, INK_AREA.y + comp.cursorLine * COMPOSE_LINE_H + 2, 1, 12);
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
    for (const { id, label: text, r: { x, y, w, h } } of SIDE_BTNS) {
      const state: ButtonState = this.pressed === id ? "down" : "up";
      button(c, x, y, w, h, state);
      if (id === "exit") toolIcon(c, "exit", x + Math.floor(w / 2), y + Math.floor(h / 2) + (state === "down" ? 1 : 0));
      else label(c, text, x, y, w, h, state);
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

/** PictureChat title with an illustrated pencil underline. */
function drawTitle(c: CanvasRenderingContext2D, cx: number, y: number) {
  const s = CHAT_NAME;
  // double-strike for a bold title
  const x = Math.floor(cx - (measure(s) + 1) / 2);
  drawText(c, s, x, y, PAL.tealDark);
  drawText(c, s, x + 1, y, PAL.tealDark);
  c.fillStyle = PAL.teal;
  for (let i = 0; i < measure(s) + 1; i++) c.fillRect(x + i, y + 14 + (Math.floor(i / 3) % 2), 1, 1);
}

/** True when a message contains rainbow-pen ink. */
export function hasRainbowInk(bmp: InkBitmap): boolean {
  for (let i = 0; i < bmp.px.length; i++) if (bmp.px[i] >= INK_RAINBOW_FIRST) return true;
  return false;
}
