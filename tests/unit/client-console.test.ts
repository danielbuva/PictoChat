import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import * as THREE from "three";
import { encodeBitmap, type ChatMessage, type ServerMsg } from "@dualscreen/shared";
import { attachKeyboard } from "../../client/src/input/keyboard";
import { attachTouchBridge } from "../../client/src/input/touchBridge";
import { PictureChatApp } from "../../client/src/apps/picturechat/PictureChatApp";
import { CHAT_EXIT, INK_AREA } from "../../client/src/apps/picturechat/layout";
import { nameTagWidth } from "../../client/src/apps/picturechat/ui";
import type { System as VirtualSystem } from "../../client/src/os/System";
import type { Button } from "../../client/src/os/types";

class TestCanvas extends EventTarget {
  width = 256;
  height = 192;
  dataset = {};
  captured: number | null = null;
  ctx = {
    drawImage: vi.fn(),
    fillRect: vi.fn(),
    clearRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    rect: vi.fn(),
    clip: vi.fn(),
    createImageData: vi.fn((w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) })),
    putImageData: vi.fn(),
  };

  getContext() { return this.ctx; }
  getBoundingClientRect() { return { left: 0, top: 0, width: 256, height: 192 }; }
  setPointerCapture(id: number) { this.captured = id; }
  hasPointerCapture(id: number) { return this.captured === id; }
  releasePointerCapture() { this.captured = null; }
}

class TestSocket {
  static OPEN = 1;
  static latest: TestSocket;
  readyState = TestSocket.OPEN;
  sent: { t: string }[] = [];
  onopen?: () => void;
  onmessage?: (event: { data: string }) => void;
  constructor() { TestSocket.latest = this; }
  send(data: string) { this.sent.push(JSON.parse(data)); }
  receive(msg: ServerMsg) { this.onmessage?.({ data: JSON.stringify(msg) }); }
  close() { this.readyState = 3; }
}

const me = { id: "alice0001", nickname: "A", color: 3 };
let System: typeof VirtualSystem;
let getNet: typeof import("../../client/src/apps/picturechat/session").getNet;
let PictureChatAppClass: typeof PictureChatApp;
let system: VirtualSystem;
let app: PictureChatApp;
let seat = 0;
const state = () => app as unknown as {
  composer: { bitmap: { px: Uint8Array }; nameTagW: number };
  log: { kind: "notice" | "msg"; room?: number }[];
  pressed: string | null;
};
const inkCount = () => state().composer.bitmap.px.filter(Boolean).length;
const inkPoint = (x: number, y: number) => ({ x: INK_AREA.x + x, y: INK_AREA.y + y });

beforeAll(async () => {
  vi.stubGlobal("document", { createElement: () => new TestCanvas() });
  vi.stubGlobal("location", new URL("http://localhost/?s=TEST"));
  vi.stubGlobal("WebSocket", TestSocket);
  const storage = new Map();
  vi.stubGlobal("sessionStorage", {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => storage.set(k, v),
    removeItem: (k: string) => storage.delete(k),
  });
});

afterAll(() => vi.unstubAllGlobals());

async function welcome() {
  const socket = TestSocket.latest;
  socket.onopen?.();
  await vi.waitFor(() => expect(socket.sent[0]?.t).toBe("hello"));
  socket.receive({ t: "welcome", room: null, resume: "token-" + ++seat, you: me, counts: [0, 0, 0, 0] });
  return socket;
}

beforeEach(async () => {
  vi.resetModules();
  ({ System } = await import("../../client/src/os/System"));
  ({ getNet } = await import("../../client/src/apps/picturechat/session"));
  ({ PictureChatApp: PictureChatAppClass } = await import("../../client/src/apps/picturechat/PictureChatApp"));
  system = new System();
  system.register("picturechat", () => (app = new PictureChatAppClass()));
  system.register("menu", () => ({ id: "menu", start() {}, stop() {}, frame: () => false, touch() {}, button() {} }));
  system.powerOn("picturechat");
  await welcome();
});

afterEach(() => {
  system.powerOffNow();
  getNet().close();
});

function join(room = 0) {
  getNet().join(room);
  TestSocket.latest.receive({ t: "joined", room, members: [me], seq: 0 });
}

function startRoom() {
  join();
}

it("clears the displayed chat log when the acknowledged room changes", () => {
  startRoom();
  const msg: ChatMessage = { seq: 1, room: 0, id: "msg001", from: me, w: 228, h: 16, data: encodeBitmap({ w: 228, h: 16, px: new Uint8Array(228 * 16) }), ts: 0 };
  TestSocket.latest.receive({ t: "message", msg });
  expect(state().log.map(({ kind }) => kind)).toEqual(["notice", "msg"]);
  getNet().join(1);
  TestSocket.latest.receive({ t: "joined", room: 1, members: [me], seq: 10 });
  expect(state().log.map(({ kind, room }) => [kind, room])).toEqual([["notice", 1]]);
});

it("power-off leaves and closes the singleton even after switching away from PictureChat", async () => {
  startRoom();
  const net = getNet();
  const socket = TestSocket.latest;
  system.launch("menu");
  system.powerOffNow();
  expect(net.status).toBe("offline");
  expect(socket.sent.at(-1)).toEqual({ t: "leave" });
  expect(socket.readyState).toBe(3);
  system.powerOn("picturechat");
  expect(getNet()).not.toBe(net);
  await welcome();
  expect(TestSocket.latest.sent[0]).not.toHaveProperty("resume");
});

it("closing the lid cancels the stroke without adding an endpoint", () => {
  startRoom();
  system.touch({ phase: "down", ...inkPoint(135, 27) });
  expect(inkCount()).toBe(1);
  system.setLid(false);
  system.setLid(true);
  system.touch({ phase: "move", ...inkPoint(155, 37) });
  expect(inkCount()).toBe(1);
});

it("closing the lid while SELECT is held preserves the draft", () => {
  startRoom();
  const w = INK_AREA.w;
  const px = new Uint8Array(w * 16);
  px[85] = 1;
  TestSocket.latest.receive({ t: "message", msg: {
    seq: 1, room: 0, id: "msg001", from: me, w, h: 16, data: encodeBitmap({ w, h: 16, px }), ts: 0,
  } });
  const draftPoint = inkPoint(130, 30);
  system.touch({ phase: "down", ...draftPoint });
  system.touch({ phase: "up", ...draftPoint });
  system.button("SELECT", true);
  system.setLid(false);
  system.setLid(true);
  system.button("SELECT", false);
  expect(system.heldButtons.size).toBe(0);
  expect(state().composer.bitmap.px[85]).toBe(0);
  expect(state().composer.bitmap.px[30 * w + 130]).toBe(1);
});

it("pointercancel on the 3D touch bridge clears a press without activation", () => {
  startRoom();
  const canvas = new TestCanvas();
  const camera = new THREE.OrthographicCamera(-128, 128, 96, -96, 0.1, 100);
  camera.position.z = 5;
  camera.updateMatrixWorld();
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(256, 192));
  screen.updateMatrixWorld();
  const detach = attachTouchBridge({
    canvas: canvas as unknown as HTMLCanvasElement, camera: () => camera, screen: () => screen,
    system, size: () => ({ w: 256, h: 192 }),
  });
  const clientX = CHAT_EXIT.x + CHAT_EXIT.w / 2;
  const clientY = CHAT_EXIT.y + CHAT_EXIT.h / 2;
  const pointer = (type: string) => Object.assign(new Event(type), { pointerId: 1, clientX, clientY, button: 0 });
  try {
    canvas.dispatchEvent(pointer("pointerdown"));
    expect(state().pressed).toBe("exit");
    canvas.dispatchEvent(pointer("pointercancel"));
    expect(state().pressed).toBeNull();
    expect(TestSocket.latest.sent.at(-1)?.t).toBe("join");
  } finally {
    detach();
    screen.geometry.dispose();
  }
});

it("retains other sources' held buttons across text release, duplicate mappings, and keyboard blur", () => {
  startRoom();
  const target = new EventTarget();
  vi.stubGlobal("HTMLElement", class {});
  vi.stubGlobal("addEventListener", target.addEventListener.bind(target));
  vi.stubGlobal("removeEventListener", target.removeEventListener.bind(target));
  const detach = attachKeyboard(system);
  const key = (type: string, code: string, text: string) => target.dispatchEvent(
    Object.assign(new Event(type), { code, key: text }),
  );
  const held = (...buttons: Button[]) => expect([...system.heldButtons]).toEqual(buttons);
  try {
    system.button("A", true);
    key("keydown", "KeyX", "x");
    key("keyup", "KeyX", "x");
    held("A");
    system.launch("menu");
    system.button("B", true);
    key("keydown", "KeyZ", "z");
    key("keydown", "Backspace", "Backspace");
    key("keyup", "KeyZ", "z");
    held("A", "B");
    system.button("B", false);
    held("A", "B");
    target.dispatchEvent(new Event("blur"));
    held("A");
  } finally {
    detach();
  }
});

it("recalculates the composer reservation when the server updates the self profile", () => {
  startRoom();
  system.touch({ phase: "down", ...inkPoint(20, 0) });
  system.touch({ phase: "up", ...inkPoint(20, 0) });
  expect(state().composer.bitmap.px[20]).toBe(1);
  const renamed = { ...me, nickname: "LongerName" };
  TestSocket.latest.receive({ t: "member_update", room: 0, member: renamed });
  expect(state().composer.nameTagW).toBe(nameTagWidth(renamed.nickname) + 1);
  expect(state().composer.bitmap.px[20]).toBe(0);
});

it("reuses the live canvas and pixel buffer across cursor repaints and ink changes", () => {
  startRoom();
  const canvases: TestCanvas[] = [];
  const create = vi.spyOn(document, "createElement").mockImplementation(() => {
    const canvas = new TestCanvas();
    canvases.push(canvas);
    return canvas as unknown as HTMLCanvasElement;
  });
  try {
    system.frame(0, 0);
    for (let i = 1; i <= 60; i++) system.frame(0, i * 500);
    const x = 135;
    const y = 27;
    system.touch({ phase: "down", ...inkPoint(x, y) });
    system.touch({ phase: "up", ...inkPoint(x, y) });
    system.frame(0, 30_000);
    expect(canvases).toHaveLength(1);
    const ctx = canvases[0].ctx;
    expect(ctx.createImageData).toHaveBeenCalledTimes(1);
    expect(ctx.putImageData).toHaveBeenCalledTimes(2);
    const [image] = ctx.putImageData.mock.lastCall!;
    expect(image.data[(y * INK_AREA.w + x) * 4 + 3]).toBe(255);
  } finally {
    create.mockRestore();
  }
});
