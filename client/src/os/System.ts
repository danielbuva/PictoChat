import { Screen } from "../screens/Screen";
import type { App, AppContext, Button, Screens, SoundName, TouchEvent } from "./types";
import { sfx } from "./sound";

export type PowerState = "off" | "booting" | "on" | "sleep";

type AppFactory = () => App;

/**
 * The virtual console: owns both screens, power/sleep state and routes input
 * to the active app. One instance per page.
 */
export class System {
  readonly screens: Screens = { top: new Screen("top"), bottom: new Screen("bottom") };
  power: PowerState = "off";
  lidOpen = true;
  private registry = new Map<string, AppFactory>();
  private app: App | null = null;
  private appId: string | null = null;
  private listeners = new Set<() => void>();
  private held = new Set<Button>();
  private touching = false;

  register(id: string, factory: AppFactory) {
    this.registry.set(id, factory);
  }

  get activeAppId() {
    return this.appId;
  }

  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    for (const l of this.listeners) l();
  }

  private ctx(): AppContext {
    return {
      screens: this.screens,
      launch: (id) => queueMicrotask(() => this.launch(id)),
      sound: (n: SoundName) => sfx(n),
    };
  }

  launch(id: string) {
    const factory = this.registry.get(id);
    if (!factory) throw new Error(`unknown app ${id}`);
    this.app?.stop();
    this.touching = false;
    this.app = factory();
    this.appId = id;
    this.app.start(this.ctx());
    this.emit();
  }

  powerOn(bootApp = "boot") {
    if (this.power !== "off") return;
    this.power = "booting";
    this.launch(bootApp);
    this.power = "on";
    this.emit();
  }

  powerOff() {
    this.app?.stop();
    this.app = null;
    this.appId = null;
    this.power = "off";
    this.screens.top.clear("#000");
    this.screens.bottom.clear("#000");
    this.screens.top.present();
    this.screens.bottom.present();
    this.emit();
  }

  togglePower() {
    if (this.power === "off") this.powerOn();
    else this.powerOff();
  }

  setLid(open: boolean) {
    if (this.lidOpen === open) return;
    this.lidOpen = open;
    if (this.power === "on" && !open) this.power = "sleep";
    else if (this.power === "sleep" && open) this.power = "on";
    // Releasing any touch so closing the lid never draws.
    if (!open && this.touching) this.touch({ phase: "up", x: -1, y: -1 });
    this.emit();
  }

  get awake() {
    return this.power === "on" && this.lidOpen;
  }

  frame(dt: number, now: number) {
    // Apps keep running while asleep (network stays connected) but screens are dark.
    if (!this.app) return;
    const changed = this.app.frame(dt, now);
    if (changed) {
      this.screens.top.present();
      this.screens.bottom.present();
    }
  }

  touch(e: TouchEvent) {
    if (!this.awake || !this.app) return;
    if (e.phase === "down") this.touching = true;
    else if (!this.touching) return;
    if (e.phase === "up") this.touching = false;
    this.app.touch(e);
  }

  button(b: Button, down: boolean) {
    if (down === this.held.has(b)) return;
    if (down) this.held.add(b);
    else this.held.delete(b);
    this.emit();
    if (!this.awake || !this.app) return;
    this.app.button(b, down);
  }

  get heldButtons(): ReadonlySet<Button> {
    return this.held;
  }

  /** Whether the active app currently wants printable keys as text input. */
  get wantsText() {
    return !!this.app?.wantsText?.();
  }

  text(ch: string) {
    if (!this.awake || !this.app) return;
    this.app.text?.(ch);
  }
}

export const system = new System();
