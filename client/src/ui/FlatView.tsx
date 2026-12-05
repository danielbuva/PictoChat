import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { SCREEN_H, SCREEN_W } from "@dualscreen/shared";
import { system } from "../os/System";
import { BUTTON_LABELS } from "../input/bindings";
import { pollGamepads } from "../input/keyboard";
import { preventNativeTouchPan } from "../input/nativeTouchPan";
import { consoleYaw, mapFlatTouch } from "../orientation";
import type { Button } from "../os/types";
import { useStore } from "../store/profile";
import "./flat-controls.css";

type PadInput = number | `key:${string}` | `click:${Button}`;
const subscribeToConsole = (listener: () => void) => system.subscribe(listener);
const activatesButton = (key: string) => key === "Enter" || key === " ";

/**
 * Accessibility / small-device view: both screens drawn flat at the largest
 * integer-friendly scale, with on-screen buttons. Input maps 1:1 to logical pixels.
 */
export function FlatView() {
  const orientation = useStore((s) => s.orientation);
  const model = useStore((s) => s.hardware.model);
  const layout = useStore((s) => s.flatLayout);
  const swapped = useStore((s) => s.flatSwap);
  const backlight = useSyncExternalStore(subscribeToConsole, () => system.power === "off" ? 1 : system.backlight);
  const [SystemControls, setSystemControls] = useState<typeof import("./FlatSystemControls").FlatSystemControls>();
  const [systemControlsError, setSystemControlsError] = useState(false);
  const book = orientation !== "normal";
  const width = book ? SCREEN_H : SCREEN_W;
  const height = book ? SCREEN_W : SCREEN_H;
  const flatRef = useRef<HTMLElement>(null);
  const topRef = useRef<HTMLCanvasElement>(null);
  const botRef = useRef<HTMLCanvasElement>(null);
  const systemTrigger = useRef<HTMLButtonElement>(null);
  const held = useRef(new Map<PadInput, { button: Button; control: HTMLButtonElement; source: symbol; timer?: number }>());

  async function openSystemControls() {
    setSystemControlsError(false);
    try {
      const { FlatSystemControls } = await import("./FlatSystemControls");
      setSystemControls(() => FlatSystemControls);
    } catch {
      setSystemControlsError(true);
    }
  }

  const release = useCallback((input: PadInput, cancelled?: boolean) => {
    const active = held.current.get(input);
    if (!active) return;
    held.current.delete(input);
    clearTimeout(active.timer);
    if (![...held.current.values()].some(({ control }) => control === active.control)) delete active.control.dataset.pressed;
    system.button(active.button, false, active.source, cancelled);
  }, []);

  const press = (input: PadInput, button: Button, control: HTMLButtonElement, pulse?: boolean) => {
    if (held.current.has(input)) return;
    const source = Symbol(button);
    const timer = pulse ? window.setTimeout(() => release(input), 80) : undefined;
    held.current.set(input, { button, control, source, timer });
    control.dataset.pressed = "true";
    system.button(button, true, source);
  };

  useEffect(() => {
    const releaseAll = () => { for (const input of held.current.keys()) release(input, true); };
    window.addEventListener("blur", releaseAll);
    return () => {
      window.removeEventListener("blur", releaseAll);
      releaseAll();
    };
  }, [release]);

  useLayoutEffect(() => {
    const view = flatRef.current;
    const hud = document.querySelector<HTMLElement>(".hud");
    if (!view || !hud) return;
    const update = () => {
      const rect = hud.getBoundingClientRect();
      const bottom = rect.top > window.innerHeight / 2;
      view.style.setProperty("--flat-hud-bottom", `${bottom ? 8 : hud.offsetTop + rect.height + 8}px`);
      view.style.setProperty("--flat-bottom-inset", `${bottom ? window.innerHeight - rect.top + 8 : 0}px`);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(hud);
    window.addEventListener("resize", update);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", update);
    };
  }, []);

  useLayoutEffect(() => {
    const unsubscribe = ([
      [topRef.current, system.screens.top],
      [botRef.current, system.screens.bottom],
    ] as const).map(([canvas, screen]) => {
      const ctx = canvas?.getContext("2d");
      if (!ctx) return;
      ctx.imageSmoothingEnabled = false;
      ctx.resetTransform();
      ctx.translate(width / 2, height / 2);
      ctx.rotate(-consoleYaw(orientation));
      const present = () => ctx.drawImage(screen.canvas, -SCREEN_W / 2, -SCREEN_H / 2);
      present();
      return screen.onPresent(present);
    });
    return () => { for (const dispose of unsubscribe) dispose?.(); };
  }, [orientation, width, height]);

  useLayoutEffect(() => { system.setDisplayedModel(model); }, [model]);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      pollGamepads(system);
      system.frame(Math.min(0.05, Math.max(0, (now - last) / 1000)), now);
      last = now;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  useLayoutEffect(() => {
    const c = botRef.current!;
    let active: number | null = null;
    let activeTouch = false;
    const map = (e: PointerEvent) => {
      const r = c.getBoundingClientRect();
      const point = mapFlatTouch((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, orientation);
      return { ...point, timeStamp: e.timeStamp };
    };
    const down = (e: PointerEvent) => {
      if (active !== null || e.button > 0) return;
      active = e.pointerId;
      activeTouch = e.pointerType === "touch";
      c.setPointerCapture(e.pointerId);
      e.preventDefault();
      system.touch({ phase: "down", ...map(e) });
      system.flushTouch();
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId !== active) return;
      const events = e.getCoalescedEvents?.();
      for (const ev of events?.length ? events : [e]) system.touch({ phase: "move", ...map(ev) });
      system.flushTouch();
    };
    const finish = (e: PointerEvent) => {
      if (e.pointerId !== active) return;
      active = null;
      activeTouch = false;
      system.touch(e.type === "pointerup" ? { phase: "up", ...map(e) } : { phase: "cancel", x: -1, y: -1 });
      system.flushTouch();
    };
    // Capture listeners run before target observers, matching the 3D touch bridge.
    c.addEventListener("pointerdown", down, true);
    c.addEventListener("pointermove", move, true);
    c.addEventListener("pointerup", finish, true);
    c.addEventListener("pointercancel", finish, true);
    c.addEventListener("lostpointercapture", finish, true);
    const restoreNativePan = preventNativeTouchPan(c, () => activeTouch);
    return () => {
      restoreNativePan();
      c.removeEventListener("pointerdown", down, true);
      c.removeEventListener("pointermove", move, true);
      c.removeEventListener("pointerup", finish, true);
      c.removeEventListener("pointercancel", finish, true);
      c.removeEventListener("lostpointercapture", finish, true);
      if (active !== null) {
        system.touch({ phase: "cancel", x: -1, y: -1 });
        if (c.hasPointerCapture(active)) c.releasePointerCapture(active);
      }
    };
  }, [orientation]);

  const btn = (b: Button, label: string = b, name: string = BUTTON_LABELS[b]) => (
    <button
      type="button"
      className={`pad pad-${b.toLowerCase()}`}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        press(e.pointerId, b, e.currentTarget);
      }}
      onPointerUp={(e) => release(e.pointerId)}
      onPointerCancel={(e) => release(e.pointerId, true)}
      onLostPointerCapture={(e) => release(e.pointerId, true)}
      onKeyDown={(e) => {
        if (!activatesButton(e.key) || e.altKey || e.ctrlKey || e.metaKey) return;
        e.preventDefault();
        if (!e.repeat) press(`key:${e.code}`, b, e.currentTarget);
      }}
      onKeyUp={(e) => {
        if (!activatesButton(e.key)) return;
        e.preventDefault();
        release(`key:${e.code}`);
      }}
      onBlur={() => {
        for (const [input, active] of held.current) {
          if (active.button === b && typeof input === "string" && input.startsWith("key:")) release(input, true);
        }
      }}
      onClick={(e) => {
        // Assistive activation can send only a click. Hold it long enough for an emulated frame.
        if (e.detail !== 0) return;
        const input = `click:${b}` as const;
        release(input);
        press(input, b, e.currentTarget, true);
      }}
      aria-label={name}
    >
      {label}
    </button>
  );

  return (
    <main ref={flatRef} className={book ? `flat flat-book flat-${orientation}` : "flat"} aria-label="Flat console">
      <div className="flat-screen-area">
        <div className="flat-screens" role="group" aria-label="Console screens" data-layout={layout} data-swapped={swapped}
          style={backlight === 1 ? undefined : { "--flat-screen-filter": `brightness(${backlight})` } as CSSProperties}>
          <canvas ref={topRef} width={width} height={height} className="flat-screen" role="img" aria-label="Top screen" data-testid="flat-top" hidden={layout === "single" && !swapped} />
          <canvas ref={botRef} width={width} height={height} className="flat-screen touch" role="img" aria-label="Bottom touch screen" data-testid="flat-bottom" hidden={layout === "single" && swapped} />
        </div>
      </div>
      <div className="flat-controls" role="group" aria-label="Console buttons">
        <div className="pad-bank">
          {btn("L", "L", "L shoulder")}
          <div className="dpad" role="group" aria-label="Directional pad">
            {btn("UP", "▲")}
            {btn("LEFT", "◀")}
            {btn("RIGHT", "▶")}
            {btn("DOWN", "▼")}
          </div>
        </div>
        <div className="sys" role="group" aria-label="System buttons">
          {btn("SELECT", "select")}
          {btn("START", "start")}
          <button type="button" className="pad" ref={systemTrigger} aria-haspopup="dialog" aria-label="System controls"
            onClick={() => void openSystemControls()}>System</button>
        </div>
        <div className="pad-bank">
          {btn("R", "R", "R shoulder")}
          <div className="face" role="group" aria-label="Face buttons">
            {btn("X")}
            {btn("Y")}
            {btn("A")}
            {btn("B")}
          </div>
        </div>
      </div>
      {systemControlsError && <p role="alert">System controls could not load. Reconnect and try again.</p>}
      {SystemControls && <SystemControls model={model} close={() => {
        setSystemControls(undefined);
        systemTrigger.current?.focus();
      }} />}
    </main>
  );
}
