import { Screen } from "../screens/Screen";
import { isDSiModel, ScreenChange, type App, type AppContext, type Button, type CartridgeAwareApp, type FrameChanges, type InsertedCartridge, type Screens, type SoundName, type TextModifiers, type TouchEvent, type TransitionOptions } from "./types";
import { sfx } from "./sound";
import { useStore, type ConsoleModel } from "../store/profile";
import { virtualNow } from "./time";
import { closeNet } from "../apps/picturechat/session";

export type PowerState = "off" | "booting" | "on" | "sleep";

type AppFactory = (model: ConsoleModel) => App;

/** App-rendered intensities, dimmest first. Stored steps 0–3 keep their original output. */
const BACKLIGHT = [0.25, 0.42, 0.6, 0.8, 1];

export function backlightIntensity(storedStep: number) {
  return BACKLIGHT[storedStep + 1] ?? 1;
}
const CONSOLE_BUTTONS = Symbol("console buttons");

interface Fade {
  phase: "out" | "in";
  t: number;
  dur: number;
  color: string;
  /** Run when the "out" half completes (switch app / power off). */
  then?: () => void;
  /** No fade-in afterwards (power off). */
  final?: boolean;
}

/**
 * The virtual console: owns both screens, power/sleep state, backlight,
 * the virtual clock and routes input to the active app. One instance per page.
 */
export class System {
  readonly screens: Screens = { top: new Screen("top"), bottom: new Screen("bottom") };
  power: PowerState = "off";
  lidOpen = true;
  private registry = new Map<string, AppFactory>();
  private app: App | null = null;
  private appId: string | null = null;
  private model: ConsoleModel | undefined;
  private listeners = new Set<() => void>();
  private soundListeners = new Set<(n: SoundName) => void>();

  /** Observe UI sounds (accessibility captions, tests). Returns an unsubscribe. */
  onSound(fn: (n: SoundName) => void) {
    this.soundListeners.add(fn);
    return () => this.soundListeners.delete(fn);
  }
  private held = new Set<Button>();
  private buttonOwners = new Map<Button, Set<symbol>>();
  private touching = false;
  private frameTime = 0;
  private deferredDt = 0;
  private flushedTouch = false;
  private fade: Fade | null = null;
  private snaps: { top: HTMLCanvasElement; bottom: HTMLCanvasElement } | null = null;
  private shuttingDown = false;

  // ---- DS card slot -------------------------------------------------------
  private card: InsertedCartridge | null = null;

  /** The card currently in the DS slot, if any. Independent of power state. */
  get cartridge(): InsertedCartridge | null {
    return this.card;
  }

  /**
   * Physically insert a card. Like the hardware, the slot accepts a card at any
   * time; the system menu notices it when it next draws.
   */
  insertCartridge(card: InsertedCartridge) {
    if (this.card?.cartridgeId === card.cartridgeId) return;
    if (this.card) throw new Error("slot occupied");
    this.card = card;
    this.emit();
  }

  /** The user renamed the card that is in the slot. */
  relabelCartridge(cartridgeId: string, label: string) {
    if (this.card?.cartridgeId !== cartridgeId) return;
    this.card = { ...this.card, label };
    this.emit();
  }

  /**
   * Physically remove the card. If a game from it is running, the app gets a
   * chance to flush its save, then the console shows the hardware-style error.
   */
  async ejectCartridge() {
    if (!this.card) return;
    const app = this.app as Partial<CartridgeAwareApp> | null;
    this.card = null;
    if (app && typeof app.cartridgeRemoved === "function") {
      await app.cartridgeRemoved();
      if (this.registry.has("card-error")) this.launch("card-error");
    }
    this.emit();
  }

  hasApp(id: string) {
    return this.registry.has(id);
  }

  register(id: string, factory: AppFactory) {
    this.registry.set(id, factory);
  }

  get activeAppId() {
    return this.appId;
  }

  /** The running app instance (tests and dev tools). */
  get activeApp(): App | null {
    return this.app;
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
      sound: (n: SoundName) => {
        sfx(n);
        for (const l of this.soundListeners) l(n);
      },
      transition: (id, opts) => queueMicrotask(() => this.transition(id, opts)),
    };
  }

  // ---- backlight ----------------------------------------------------------

  private get minimumBrightnessStep() {
    return isDSiModel(this.displayedModel) ? -1 : 0;
  }

  get brightnessLevels() {
    return this.displayedModel === "phat" ? 2 : 4 - this.minimumBrightnessStep;
  }

  /** Zero-based position in the displayed console's brightness control. */
  get brightness(): number {
    const { settings } = useStore.getState();
    if (this.displayedModel === "phat") return Number(settings.originalDisplayLight !== false);
    return Math.max(0, settings.brightness - this.minimumBrightnessStep);
  }

  set brightness(level: number) {
    this.setBrightness(level);
  }

  setBrightness(level: number) {
    const b = Math.max(0, Math.min(this.brightnessLevels - 1, Math.round(level)));
    this.app?.brightnessChanged?.(b);
    if (b === this.brightness) return;
    useStore.getState().setSettings(this.displayedModel === "phat"
      ? { originalDisplayLight: b === 1 }
      : { brightness: b + this.minimumBrightnessStep });
    this.emit();
  }

  /** The DSi rocker adjusts brightness while SELECT is held. Cancel PictureChat's
   * SELECT gesture so the same chord cannot subsequently clear a drawing. */
  adjustBrightnessWithSelect(direction: number) {
    if (!this.awake || !isDSiModel(this.displayedModel) || !this.held.has("SELECT")) return false;
    if (this.appId === "picturechat") this.app?.button("SELECT", false, true);
    this.setBrightness(this.brightness + direction);
    return true;
  }

  /** Activate the original DS or DS Lite menu light control. */
  cycleBrightness() {
    this.setBrightness((this.brightness + 1) % this.brightnessLevels);
  }

  get backlight(): number {
    if (!this.awake) return 0;
    // Ambient light keeps the original DS's transflective LCD readable with its lamp off.
    if (this.displayedModel === "phat") return this.brightness ? 1 : backlightIntensity(0);
    return backlightIntensity(Math.max(this.minimumBrightnessStep, useStore.getState().settings.brightness));
  }

  // ---- virtual clock ------------------------------------------------------

  /** Current console time (real time + the user-set offset). */
  now(): Date {
    return virtualNow(useStore.getState().settings.clockOffsetMs);
  }

  setClock(target: Date) {
    useStore.getState().setSettings({ clockOffsetMs: target.getTime() - Date.now() });
    this.emit();
  }

  // ---- apps ---------------------------------------------------------------

  launch(id: string) {
    const factory = this.registry.get(id);
    if (!factory) throw new Error(`unknown app ${id}`);
    // An explicit launch cancels any pending transition.
    if (this.fade && !this.fade.final) this.fade = null;
    this.startApp(id, factory);
  }

  get displayedModel() {
    return this.model ?? useStore.getState().hardware.model;
  }

  /** Commit firmware style in the same render that makes this model visible. */
  setDisplayedModel(model: ConsoleModel) {
    const previous = this.model;
    this.model = model;
    if (model === previous || this.shuttingDown || !this.app) return;
    if (previous !== undefined && isDSiModel(previous) === isDSiModel(model)) return;
    const menu = this.appId === "menu" ? this.registry.get("menu") : undefined;
    const app = this.app;
    if (menu) {
      const selection = app.menuSelection?.();
      this.startApp("menu", menu, (next) => next.restoreMenuSelection?.(selection));
    } else if (app.setModel) {
      app.setModel(model);
    } else {
      return;
    }
    // Preserve an existing in-app transition without adding another animation.
    const fade = this.fade;
    if (fade) this.restoreSnapshot();
    const changed = this.app.frame(0, this.frameTime);
    if (fade) {
      if (changed) this.snapshot();
      const progress = Math.min(1, fade.t / fade.dur);
      this.compositeFade(fade.phase === "out" ? progress : 1 - progress);
    } else {
      this.presentScreens(changed);
    }
  }

  private startApp(id: string, factory: AppFactory, configure?: (app: App) => void) {
    this.cancelTouch();
    this.app?.stop();
    this.app = factory(this.displayedModel);
    configure?.(this.app);
    this.appId = id;
    this.deferredDt = 0;
    this.flushedTouch = false;
    this.app.start(this.ctx());
    this.emit();
  }

  /** Fade out, switch to `id`, fade in. Input is ignored while fading. */
  transition(id: string, opts: TransitionOptions = {}) {
    const factory = this.registry.get(id);
    if (!factory) throw new Error(`unknown app ${id}`);
    if (!this.app || this.shuttingDown) return this.launch(id);
    this.beginFade(opts.color ?? "#fff", opts.duration ?? 0.25, () => this.startApp(id, factory));
  }

  get transitioning() {
    return !!this.fade;
  }

  private beginFade(color: string, dur: number, then: () => void, final = false) {
    this.cancelTouch();
    this.fade = { phase: "out", t: 0, dur, color, then, final };
    this.snapshot();
  }

  private snapshot() {
    if (typeof document === "undefined") return;
    if (!this.snaps) {
      const mk = (s: Screen) => {
        const c = document.createElement("canvas");
        c.width = s.canvas.width;
        c.height = s.canvas.height;
        return c;
      };
      this.snaps = { top: mk(this.screens.top), bottom: mk(this.screens.bottom) };
    }
    for (const k of ["top", "bottom"] as const) {
      const g = this.snaps[k].getContext("2d")!;
      g.clearRect(0, 0, this.snaps[k].width, this.snaps[k].height);
      g.drawImage(this.screens[k].canvas, 0, 0);
    }
  }

  /** Composite the last clean app frame with the fade colour at `alpha`. */
  private compositeFade(alpha: number) {
    if (!this.snaps || !this.fade) return;
    for (const k of ["top", "bottom"] as const) {
      const s = this.screens[k];
      s.ctx.globalAlpha = 1;
      s.ctx.drawImage(this.snaps[k], 0, 0);
      s.ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
      s.ctx.fillStyle = this.fade.color;
      s.ctx.fillRect(0, 0, s.canvas.width, s.canvas.height);
      s.ctx.globalAlpha = 1;
      s.present();
    }
  }

  // ---- power --------------------------------------------------------------

  powerOn(bootApp = "boot") {
    if (this.power !== "off") return;
    this.fade = null;
    this.shuttingDown = false;
    this.power = "booting";
    this.launch(bootApp);
    this.power = this.lidOpen ? "on" : "sleep";
    this.emit();
  }

  /** Power off with a short fade to black (instant if nothing is running). */
  powerOff() {
    if (this.power === "off" || this.shuttingDown) return;
    if (!this.app || !this.awake) return this.powerOffNow();
    this.shuttingDown = true;
    this.beginFade("#000", 0.35, () => this.powerOffNow(), true);
    this.emit();
  }

  /** Immediate power cut. */
  powerOffNow() {
    this.cancelTouch();
    this.app?.stop();
    closeNet();
    this.app = null;
    this.appId = null;
    this.fade = null;
    this.shuttingDown = false;
    this.power = "off";
    this.buttonOwners.clear();
    this.held.clear();
    this.screens.top.clear("#000");
    this.screens.bottom.clear("#000");
    this.screens.top.present();
    this.screens.bottom.present();
    this.emit();
  }

  get shuttingDownNow() {
    return this.shuttingDown;
  }

  togglePower() {
    if (this.power === "off") this.powerOn();
    else this.powerOff();
  }

  /**
   * Closing the lid sleeps: apps keep running (network stays connected) but
   * input is ignored and the backlight is off. Opening resumes exactly where
   * it left off, with a short wake chime.
   */
  setLid(open: boolean) {
    if (this.lidOpen === open) return;
    this.lidOpen = open;
    if (this.power === "on" && !open) this.power = "sleep";
    else if (this.power === "sleep" && open) {
      this.power = "on";
      sfx("wake");
    }
    if (!open) {
      this.cancelTouch();
      this.buttonOwners.clear();
      for (const b of this.held) this.setButtonHeld(b, false, true);
    }
    this.emit();
  }

  get awake() {
    return this.power === "on" && this.lidOpen;
  }

  get sleeping() {
    return this.power === "sleep";
  }

  frame(dt: number, now: number) {
    this.frameTime = now;
    // Apps keep running while asleep (network stays connected) but screens are dark.
    if (!this.app) return;
    const app = this.app;
    const f = this.fade;
    const alreadyPresented = this.flushedTouch;
    this.flushedTouch = false;
    this.deferredDt += dt;
    if (alreadyPresented && !f) return;
    dt = this.deferredDt;
    this.deferredDt = 0;
    // While fading, the screens hold "snapshot + overlay". Put the clean
    // snapshot back first so apps that draw incrementally stay correct.
    if (f) this.restoreSnapshot();
    const changed = app.frame(dt, now);
    if (!f) {
      this.presentScreens(changed);
      return;
    }
    if (changed) this.snapshot();
    f.t += dt;
    const k = Math.min(1, f.t / f.dur);
    if (f.phase === "out") {
      this.compositeFade(k);
      if (k >= 1) {
        const then = f.then;
        if (f.final) {
          this.fade = null;
          then?.();
          return;
        }
        then?.();
        // New app: render its first frame under a full overlay.
        this.fade = { ...f, phase: "in", t: 0, then: undefined };
        if (this.app && this.app !== app) {
          this.restoreSnapshot();
          this.app.frame(0, now);
          this.snapshot();
          this.compositeFade(1);
        }
      }
    } else {
      this.compositeFade(1 - k);
      if (k >= 1) this.fade = null;
    }
  }

  private restoreSnapshot() {
    if (!this.snaps) return;
    for (const k of ["top", "bottom"] as const) this.screens[k].ctx.drawImage(this.snaps[k], 0, 0);
  }

  private get inputBlocked() {
    return !this.awake || !this.app || !!this.fade || this.shuttingDown;
  }

  touch(e: TouchEvent) {
    if (e.phase === "cancel") return this.cancelTouch();
    if (this.inputBlocked || !this.app) {
      if (e.phase === "up") this.touching = false;
      return;
    }
    if (e.phase === "down") this.touching = true;
    else if (!this.touching) return;
    if (e.phase === "up") this.touching = false;
    this.app.touch(e);
  }

  /** Present touch feedback once after dispatching a browser pointer batch. */
  flushTouch() {
    if (this.inputBlocked || !this.app) return;
    // Stay on the view's frame clock and catch up any tick skipped after a present.
    const dt = this.deferredDt;
    this.deferredDt = 0;
    const changed = this.app.frame(dt, this.frameTime);
    if (!changed) return;
    this.flushedTouch = true;
    this.presentScreens(changed);
  }

  private presentScreens(changed: FrameChanges) {
    if (!changed) return;
    const screens = changed === true ? ScreenChange.Both : changed;
    if (screens & ScreenChange.Top) this.screens.top.present();
    if (screens & ScreenChange.Bottom) this.screens.bottom.present();
  }

  private cancelTouch() {
    if (!this.touching || !this.app) return;
    this.touching = false;
    if (this.app.cancelTouch) this.app.cancelTouch();
    else this.app.touch({ phase: "up", x: -1, y: -1 });
  }

  button(b: Button, down: boolean, source = CONSOLE_BUTTONS, cancelled?: boolean) {
    const owners = this.buttonOwners.get(b);
    if (down) {
      if (owners) {
        owners.add(source);
        return;
      }
      this.buttonOwners.set(b, new Set([source]));
    } else {
      if (!owners?.delete(source) || owners.size > 0) return;
      this.buttonOwners.delete(b);
    }
    this.setButtonHeld(b, down, cancelled);
  }

  private setButtonHeld(b: Button, down: boolean, cancelled?: boolean) {
    if (down) this.held.add(b);
    else this.held.delete(b);
    this.emit();
    if (!this.app || this.shuttingDown) return;
    // Releases always reach the app (so nothing stays "held"); presses only when awake.
    if (down && this.inputBlocked) return;
    this.app.button(b, down, cancelled);
  }

  get heldButtons(): ReadonlySet<Button> {
    return this.held;
  }

  /** Whether the active app currently wants printable keys as text input. */
  get wantsText() {
    return !!this.app?.wantsText?.();
  }

  text(ch: string, modifiers?: TextModifiers) {
    if (this.inputBlocked || !this.app) return;
    this.app.text?.(ch, modifiers);
  }
}

export const system = new System();
