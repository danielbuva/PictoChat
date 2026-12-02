/**
 * DEV ONLY emulator lab: load a ROM (file picker or our homebrew fixtures),
 * run it on any core in worker or main-thread mode, see both screens, play
 * with keyboard/touch, hear audio. Also the "standalone" configuration for
 * scripts/emu-bench (window.__lab).
 */
import { Screen } from "../../screens/Screen";
import { GameHost } from "../GameHost";
import { CORES, createCore } from "../registry";
import type { WasmCore } from "../WasmCore";
import type { BiosSet } from "../types";
import type { Button } from "../../os/types";
import { bench } from "./bench";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const screens = { top: new Screen("top"), bottom: new Screen("bottom") };
$("screens").append(screens.top.canvas, screens.bottom.canvas);

const coreSel = $<HTMLSelectElement>("core");
for (const c of CORES) coreSel.add(new Option(`${c.label}${c.shipped ? "" : " — bench only"}`, c.id));
const modeSel = $<HTMLSelectElement>("mode");

let core: WasmCore | null = null;
let host: GameHost | null = null;
let romBytes: Uint8Array | null = null;
let audioCtx: AudioContext | null = null;

async function fileBytes(input: HTMLInputElement) {
  const f = input.files?.[0];
  return f ? new Uint8Array(await f.arrayBuffer()) : undefined;
}

async function boot(coreId: string, mode: "worker" | "main", rom: Uint8Array, opts: { save?: Uint8Array | null; bios?: BiosSet; options?: Record<string, string> } = {}) {
  await stop();
  audioCtx ??= new AudioContext({ latencyHint: "interactive" });
  const make = async () => {
    const c = createCore(coreId, { mode, audioContext: audioCtx!, options: opts.options });
    await c.init({ bios: opts.bios });
    return c;
  };
  core = await make();
  await core.loadRom(rom, opts.save ?? null);
  romBytes = rom;
  host = new GameHost(core, screens, { autoPresent: true });
  host.attach();
  core.start();
  void audioCtx.resume();
  return { core, make };
}

async function stop() {
  host?.detach();
  host = null;
  if (core) await core.destroy();
  core = null;
}

async function bootFromUi(rom: Uint8Array) {
  const bios: BiosSet = {
    arm9: await fileBytes($("bios9")),
    arm7: await fileBytes($("bios7")),
    firmware: await fileBytes($("fw")),
  };
  await boot(coreSel.value, modeSel.value as "worker" | "main", rom, { bios });
}

$<HTMLInputElement>("rom").onchange = async (e) => {
  const bytes = await fileBytes(e.target as HTMLInputElement);
  if (bytes) await bootFromUi(bytes);
};

for (const name of ["dual-screen-input", "stress-3d"]) {
  const b = document.createElement("button");
  b.textContent = name;
  b.onclick = async () => bootFromUi(new Uint8Array(await (await fetch(`/__fixtures/roms/${name}.nds`)).arrayBuffer()));
  $("fixtures").append(b);
}

$("pause").onclick = () => {
  if (!core) return;
  const s = $("pause");
  if (s.textContent === "Pause") {
    core.pause();
    s.textContent = "Resume";
  } else {
    core.resume();
    s.textContent = "Pause";
  }
};

$("save").onclick = async () => {
  const data = await core?.flushSave();
  if (!data) return;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([data.slice().buffer]));
  a.download = "game.sav";
  a.click();
};

const KEYS: Record<string, Button> = {
  ArrowUp: "UP", ArrowDown: "DOWN", ArrowLeft: "LEFT", ArrowRight: "RIGHT",
  KeyX: "A", KeyZ: "B", KeyS: "X", KeyA: "Y", KeyQ: "L", KeyW: "R", Enter: "START", ShiftRight: "SELECT",
};
const key = (down: boolean) => (e: KeyboardEvent) => {
  const b = KEYS[e.code];
  if (!b || !host || e.target instanceof HTMLInputElement) return;
  e.preventDefault();
  host.button(b, down);
};
addEventListener("keydown", key(true));
addEventListener("keyup", key(false));
addEventListener("blur", () => host?.release());

const bottom = screens.bottom.canvas;
const toScreen = (e: PointerEvent) => {
  const r = bottom.getBoundingClientRect();
  return { x: ((e.clientX - r.left) / r.width) * 256, y: ((e.clientY - r.top) / r.height) * 192 };
};
bottom.addEventListener("pointerdown", (e) => {
  bottom.setPointerCapture(e.pointerId);
  void audioCtx?.resume();
  host?.touchEvent({ phase: "down", ...toScreen(e) });
});
bottom.addEventListener("pointermove", (e) => {
  if (e.buttons) host?.touchEvent({ phase: "move", ...toScreen(e) });
});
bottom.addEventListener("pointerup", (e) => host?.touchEvent({ phase: "up", ...toScreen(e) }));
bottom.addEventListener("pointercancel", () => host?.cancelTouch());

setInterval(async () => {
  if (!core) return;
  const s = await core.runnerStats();
  const a = await core.audioStats();
  $("stats").textContent =
    `${core.name} [${core.mode}] init ${core.initMs.toFixed(0)} ms, load ${core.loadMs.toFixed(1)} ms\n` +
    `frames ${s.frames}  fps ${(s.frames / (s.wallMs / 1000)).toFixed(1)}  core ms p50 ${s.p50.toFixed(2)} p95 ${s.p95.toFixed(2)} max ${s.max.toFixed(1)}\n` +
    `dropped ${s.paceDropped}  display-dropped ${s.displayDropped}  wasm ${(s.wasmBytes / 1048576).toFixed(0)} MiB  ` +
    (a ? `audio fill ${a.fill.toFixed(0)} ms underruns ${a.underruns}` : "");
}, 1000);

(window as unknown as { __lab: unknown }).__lab = {
  boot,
  stop,
  bench,
  get core() { return core; },
  get rom() { return romBytes; },
};
