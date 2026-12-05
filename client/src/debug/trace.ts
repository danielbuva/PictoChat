// Developer tap/drag trace, toggled per browser (see traceToggle.ts). Records what a tap or swipe hit
// and what the console and chat connection did next. "Send trace" posts the log to the collector on
// the developer's machine (scripts/trace-collector.mjs, which also serves the page); elsewhere it
// offers the log through the share sheet or as a download. Nothing is sent automatically.
// Chat text, drawings, keys, game files and saves are never recorded.
import type { System } from "../os/System";
import type { ChatNet } from "../apps/picturechat/net";
import { setTraceEnabled } from "./traceToggle";

type Entry = [number, string, Record<string, unknown>?];

const LIMIT = 4000;
const entries: Entry[] = [];
const started = performance.now();

function log(kind: string, data?: Record<string, unknown>) {
  entries.push([Math.round(performance.now() - started), kind, data]);
  if (entries.length > LIMIT) entries.splice(0, entries.length - LIMIT);
}

/** A short, content-free description of an element. */
export function describe(node: EventTarget | Element | null): string {
  if (!(node instanceof Element)) return node === window ? "window" : node === document ? "document" : String(node);
  const parts: string[] = [];
  for (let el: Element | null = node; el && parts.length < 4; el = el.parentElement) {
    let part = el.tagName.toLowerCase();
    if (el.id) part += `#${el.id}`;
    const classes = typeof el.className === "string" ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 2) : [];
    if (classes.length) part += `.${classes.join(".")}`;
    const label = el.getAttribute("aria-label") ?? el.getAttribute("data-testid");
    if (label) part += `[${label.slice(0, 40)}]`;
    parts.push(part);
    if (el.id) break;
  }
  return parts.join(" < ");
}

interface Hooks {
  system: System;
  currentNet: () => ChatNet | null;
}

function snapshot({ system, currentNet }: Hooks) {
  const net = currentNet() as unknown as { status: string; room: number | null; joining?: number | null; wantRoom?: number | null } | null;
  const app = system.activeApp as { mode?: unknown } | null;
  return {
    app: system.activeAppId,
    mode: typeof app?.mode === "string" ? app.mode : undefined,
    power: system.power,
    awake: (system as unknown as { awake?: boolean }).awake,
    net: net ? { status: net.status, room: net.room, joining: net.joining, want: net.wantRoom } : null,
  };
}

function watchDom(hooks: Hooks) {
  const moves = new Map<number, { x: number; y: number; n: number }>();
  const pointer = (e: PointerEvent) => {
    const at = { x: Math.round(e.clientX), y: Math.round(e.clientY) };
    if (e.type === "pointermove") {
      const last = moves.get(e.pointerId);
      if (!last) return;
      last.n++;
      if (Math.hypot(at.x - last.x, at.y - last.y) < 24) return;
      Object.assign(last, at);
      log("move", { id: e.pointerId, ...at });
      return;
    }
    if (e.type === "pointerdown") moves.set(e.pointerId, { ...at, n: 0 });
    const target = describe(e.target);
    const hit = describe(document.elementFromPoint(e.clientX, e.clientY));
    log(e.type.replace("pointer", "p-"), { id: e.pointerId, kind: e.pointerType, ...at, target, ...(hit !== target ? { hit } : {}) });
    if (e.type !== "pointerdown") moves.delete(e.pointerId);
    // After the page has handled it: was it consumed, and what changed?
    queueMicrotask(() => setTimeout(() => log("  after", { prevented: e.defaultPrevented, ...snapshot(hooks) }), 0));
  };
  for (const type of ["pointerdown", "pointermove", "pointerup", "pointercancel"]) addEventListener(type, pointer as EventListener, { capture: true, passive: true });
  addEventListener("click", (e) => log("click", { target: describe(e.target) }), { capture: true, passive: true });
  addEventListener("touchstart", (e) => log("touchstart", { touches: e.touches.length, target: describe(e.target) }), { capture: true, passive: true });
  addEventListener("touchcancel", () => log("touchcancel"), { capture: true, passive: true });
  addEventListener("keydown", (e) => log("key", { named: e.key.length > 1 ? e.key : "(char)", target: describe(e.target) }), { capture: true, passive: true });
  addEventListener("focusin", (e) => log("focus", { target: describe(e.target) }), { capture: true });
  addEventListener("visibilitychange", () => log("visibility", { state: document.visibilityState }));
  addEventListener("error", (e) => log("error", { message: e.message, at: `${e.filename?.split("/").pop()}:${e.lineno}` }));
  addEventListener("unhandledrejection", (e) => log("rejection", { reason: String(e.reason).slice(0, 300) }));
  for (const level of ["error", "warn"] as const) {
    const original = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      log(`console.${level}`, { text: args.map((a) => (a instanceof Error ? a.message : String(a))).join(" ").slice(0, 300) });
      original(...args);
    };
  }
}

function watchConsole(hooks: Hooks) {
  const { system } = hooks;
  const touch = system.touch.bind(system);
  let moved = 0;
  system.touch = (e) => {
    if (e.phase === "move") {
      if (++moved % 6 === 0) log("os-touch", { phase: "move", x: Math.round(e.x), y: Math.round(e.y) });
    } else {
      moved = 0;
      log("os-touch", { phase: e.phase, x: Math.round(e.x), y: Math.round(e.y), ...snapshot(hooks) });
    }
    touch(e);
  };
  const launch = system.launch.bind(system);
  system.launch = (id: string) => {
    log("launch", { id, from: system.activeAppId });
    return launch(id);
  };
  const button = (system as unknown as { button?: (...args: unknown[]) => unknown }).button;
  if (typeof button === "function") {
    (system as unknown as { button: (...args: unknown[]) => unknown }).button = (...args: unknown[]) => {
      log("os-button", { args: args.map(String).slice(0, 2) });
      return button.apply(system, args);
    };
  }
  let last = "";
  system.subscribe(() => {
    const now = JSON.stringify(snapshot(hooks));
    if (now !== last) log("state", JSON.parse((last = now)));
  });
}

function watchSockets() {
  const Native = window.WebSocket;
  let count = 0;
  class TracedSocket extends Native {
    constructor(url: string | URL, protocols?: string | string[]) {
      super(url, protocols);
      const id = ++count;
      const where = new URL(String(url));
      log("ws-new", { id, host: where.host, path: where.pathname, secure: where.protocol === "wss:" });
      this.addEventListener("open", () => log("ws-open", { id }));
      this.addEventListener("error", () => log("ws-error", { id }));
      this.addEventListener("close", (e) => log("ws-close", { id, code: e.code, reason: e.reason.slice(0, 120), clean: e.wasClean }));
      this.addEventListener("message", (e) => {
        if (typeof e.data !== "string") return log("ws-in", { id, binary: true });
        try {
          const message = JSON.parse(e.data) as { t?: unknown; room?: unknown; code?: unknown; reason?: unknown };
          log("ws-in", { id, t: message.t, room: message.room, code: message.code, reason: message.reason });
        } catch { log("ws-in", { id, unparsed: true }); }
      });
    }
    send(data: string | ArrayBufferLike | Blob | ArrayBufferView) {
      let t: unknown = "binary";
      if (typeof data === "string") try { const m = JSON.parse(data) as { t?: unknown; room?: unknown }; t = m.room === undefined ? m.t : `${String(m.t)} room=${String(m.room)}`; } catch { t = "unparsed"; }
      log("ws-out", { t, state: this.readyState });
      super.send(data);
    }
  }
  window.WebSocket = TracedSocket;
}

function environment() {
  const ua = navigator.userAgent;
  return {
    ua,
    url: location.origin + location.pathname,
    secure: isSecureContext,
    viewport: `${innerWidth}x${innerHeight}@${devicePixelRatio}`,
    touch: navigator.maxTouchPoints,
    standalone: matchMedia("(display-mode: standalone)").matches,
  };
}

function traceText() {
  const lines = [`# ${new Date().toISOString()}`, JSON.stringify(environment()), ""];
  for (const [ms, kind, data] of entries) lines.push(`${String(ms).padStart(8)}ms ${kind}${data ? " " + JSON.stringify(data) : ""}`);
  return lines.join("\n") + "\n";
}

async function offer() {
  const name = `dualscreen-trace-${new Date().toISOString().replace(/[:.]/g, "-")}.log`;
  const file = new File([traceText()], name, { type: "text/plain" });
  if (navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file], title: "DualScreen Space trace" });
    return "Shared";
  }
  const link = Object.assign(document.createElement("a"), { href: URL.createObjectURL(file), download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  return "Downloaded";
}

async function send(button: HTMLButtonElement, hooks: Hooks) {
  log("send", snapshot(hooks));
  button.textContent = "Sending…";
  try {
    const response = await fetch("/__trace", { method: "POST", body: JSON.stringify({ env: environment(), entries }), headers: { "content-type": "text/plain" } });
    button.textContent = response.ok ? `Sent ${entries.length}` : await offer();
  } catch {
    button.textContent = await offer().catch(() => "Not sent");
  }
  setTimeout(() => (button.textContent = "Send trace"), 2500);
}

function addButton(hooks: Hooks) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Send trace";
  button.dataset.traceIgnore = "";
  Object.assign(button.style, {
    position: "fixed", top: "38%", left: "max(0px, env(safe-area-inset-left))", zIndex: "2147483647", writingMode: "vertical-rl",
    font: "600 13px system-ui", padding: "12px 6px", borderRadius: "0 10px 10px 0", border: "0", background: "#d33", color: "#fff", opacity: "0.85",
  });
  button.addEventListener("click", (e) => { e.stopPropagation(); void send(button, hooks); });
  const off = document.createElement("button");
  off.type = "button";
  off.textContent = "×";
  off.setAttribute("aria-label", "Turn off the trace");
  Object.assign(off.style, {
    position: "fixed", top: "calc(38% - 34px)", left: "max(0px, env(safe-area-inset-left))", zIndex: "2147483647",
    font: "600 15px system-ui", width: "28px", height: "30px", borderRadius: "0 10px 10px 0", border: "0", background: "#555", color: "#fff", opacity: "0.85",
  });
  off.addEventListener("click", (e) => {
    e.stopPropagation();
    setTraceEnabled(false);
    location.reload();
  });
  document.body.append(button, off);
}

export function installTrace(hooks: Hooks) {
  watchSockets();
  watchDom(hooks);
  watchConsole(hooks);
  log("start", { env: environment(), ...snapshot(hooks) });
  if (document.body) addButton(hooks);
  else addEventListener("DOMContentLoaded", () => addButton(hooks), { once: true });
}
