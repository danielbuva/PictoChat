import { COMPOSE_LINE_H, COMPOSE_W, createBitmap, encodeBitmap, type Member } from "@dualscreen/shared";
import { expect, it, vi } from "vitest";
import { duration } from "../../motion/tokens";
import type { AppContext } from "../../os/types";
import { HISTORY_RAIL, TOOLS } from "./layout";
import type { NetEvent } from "./net";
import { useStore } from "../../store/profile";
import { PictureChatApp } from "./PictureChatApp";
import { roomAccent } from "./ui";

const net = vi.hoisted(() => ({
  status: "online",
  counts: [],
  room: null as number | null,
  session: "TEST",
  members: [] as Member[],
  listeners: new Set<(e: NetEvent) => void>(),
  on(listener: (e: NetEvent) => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  },
  leave() {},
}));

vi.mock("./session", () => ({ getNet: () => net, currentNet: () => net }));

function emit(e: NetEvent) {
  for (const listener of net.listeners) listener(e);
}

function screen() {
  const borders: string[] = [];
  const ctx = {
    fillStyle: "",
    save() {},
    restore() {},
    beginPath() {},
    rect() {},
    clip() {},
    drawImage() {},
    putImageData() {},
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    fillRect(x: number, y: number, w: number, h: number) {
      if (x === 0 && y === 0 && w === 256 && h === 1) borders.push(this.fillStyle);
    },
  };
  return { ctx, borders, getContext: () => ctx };
}

it("repaints both room-list frames when the saved profile color changes", () => {
  const top = screen();
  const bottom = screen();
  const colors = () => [top.borders.at(-1), bottom.borders.at(-1)];
  const original = useStore.getState().profile.color;
  const setColor = (color: number) => useStore.getState().setProfile({ color });
  const app = new PictureChatApp();
  try {
    setColor(11);
    app.start({ screens: { top, bottom } } as unknown as AppContext);
    app.frame(0, 0);
    expect(colors()).toEqual([roomAccent(11).dark, roomAccent(11).dark]);
    setColor(4);
    app.frame(0, 1);
    expect(colors()).toEqual([roomAccent(4).dark, roomAccent(4).dark]);
  } finally {
    app.stop();
    setColor(original);
  }
});

it("retargets history, accelerates a held arrow and follows the scrub rail without easing", () => {
  let now = 1000;
  const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.stubGlobal("document", { createElement: screen });
  const app = new PictureChatApp();
  const state = app as unknown as { scroll: number; presentedLogPosition: number };
  const frame = (ms: number) => {
    now += ms;
    app.frame(ms / 1000, now);
  };
  const press = (direction: "up" | "down", phase: "down" | "up") => {
    const { r } = TOOLS.find((tool) => tool.id === direction)!;
    app.touch({ phase, x: r.x + 4, y: r.y + 4 });
  };
  try {
    app.start({ screens: { top: screen(), bottom: screen() }, sound: vi.fn() } as unknown as AppContext);
    const from = { id: "peer", nickname: "Ada", color: 4 };
    emit({ t: "joined", room: 0, members: [from] });
    const data = encodeBitmap(createBitmap(COMPOSE_W, COMPOSE_LINE_H));
    for (let seq = 1; seq <= 5; seq++) {
      emit({ t: "message", msg: { id: String(seq), from, room: 0, seq, ts: now, w: COMPOSE_W, h: COMPOSE_LINE_H, data } });
    }
    frame(duration.short);
    const newest = state.presentedLogPosition;
    press("up", "down");
    press("up", "up");
    frame(17);
    const mid = state.presentedLogPosition;
    expect(mid).toBeLessThan(newest);
    expect(mid).toBeGreaterThan(newest - (COMPOSE_LINE_H + 4));
    press("down", "down");
    press("down", "up");
    frame(0);
    expect(state.presentedLogPosition).toBe(mid);
    frame(duration.quick);
    expect(state.presentedLogPosition).toBe(newest);
    expect(state.scroll).toBe(0);

    press("up", "down");
    frame(duration.medium - 1);
    expect(state.scroll).toBe(1);
    frame(1);
    expect(state.scroll).toBe(2);
    frame(duration.quick);
    expect(state.scroll).toBe(3);
    frame(duration.quick - 16);
    expect(state.scroll).toBe(4);
    press("up", "up");
    frame(500);
    expect(state.scroll).toBe(4);

    const x = 4;
    app.touch({ phase: "down", x, y: HISTORY_RAIL.y + HISTORY_RAIL.h - 1 });
    frame(0);
    expect(state.presentedLogPosition).toBe(newest);
    app.touch({ phase: "move", x, y: HISTORY_RAIL.y + HISTORY_RAIL.h / 2 });
    frame(0);
    expect(state.presentedLogPosition).toBe(newest - 5 * (COMPOSE_LINE_H + 4) / 2);
    app.cancelTouch();
    frame(duration.quick);
    expect(Number.isInteger(state.presentedLogPosition)).toBe(true);
  } finally {
    app.stop();
    clock.mockRestore();
    vi.unstubAllGlobals();
  }
});
