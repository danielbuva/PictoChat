/**
 * DEV ONLY (imported behind import.meta.env.DEV in main.tsx, so it is not in
 * production builds). Registers a minimal "emu-dev" app that runs an
 * EmulatorCore on the console's own screens, and exposes
 * window.__dualscreenEmu so the benchmark harness can boot a ROM inside the
 * real virtual console (flat view or full 3D scene). The real GameApp,
 * cartridge slot and menu integration belong to Milestone 2.
 */
import type { System } from "../os/System";
import type { App, AppContext, Button, TouchEvent } from "../os/types";
import { GameHost } from "./GameHost";
import { createCore } from "./registry";
import type { WasmCore, WasmCoreConfig } from "./WasmCore";
import type { BiosSet } from "./types";

let current: { core: WasmCore; host: GameHost | null } | null = null;

class EmuDevApp implements App {
  readonly id = "emu-dev";
  private host: GameHost | null = null;

  start(ctx: AppContext) {
    if (!current) return;
    this.host = new GameHost(current.core, ctx.screens);
    current.host = this.host;
    this.host.attach();
  }
  stop() {
    this.host?.detach();
    if (current) current.host = null;
    this.host = null;
  }
  frame() {
    return this.host?.consumeChanged() ?? false;
  }
  touch(e: TouchEvent) {
    this.host?.touchEvent(e);
  }
  cancelTouch() {
    this.host?.cancelTouch();
  }
  button(b: Button, down: boolean) {
    this.host?.button(b, down);
  }
}

export interface DevBootOptions extends Partial<WasmCoreConfig> {
  save?: Uint8Array | null;
  bios?: BiosSet;
}

export function installEmuDev(system: System) {
  system.register("emu-dev", () => new EmuDevApp());
  const stop = async () => {
    const c = current;
    current = null;
    if (c) await c.core.destroy();
  };
  (window as unknown as { __dualscreenEmu: unknown }).__dualscreenEmu = {
    /** Boot `rom` on core `id` inside the virtual console and start it. */
    async boot(id: string, rom: Uint8Array, opts: DevBootOptions = {}) {
      await stop();
      const { save, bios, ...cfg } = opts;
      const core = createCore(id, cfg);
      await core.init({ bios });
      await core.loadRom(rom, save ?? null);
      current = { core, host: null };
      if (system.power === "off") system.powerOn();
      system.launch("emu-dev");
      core.start();
      return core;
    },
    get core() {
      return current?.core ?? null;
    },
    get host() {
      return current?.host ?? null;
    },
    stop,
    /** In-page benchmark procedures (same as the lab's). */
    bench: () => import("./lab/bench").then((m) => m.bench),
  };
}
