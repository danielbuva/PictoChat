import { useEffect, useLayoutEffect, useRef } from "react";
import { SCREEN_H, SCREEN_W } from "@pictochat/shared";
import { system } from "../os/System";
import { pollGamepads } from "../input/keyboard";
import { preventNativeTouchPan } from "../input/nativeTouchPan";
import { consoleYaw, mapFlatTouch } from "../orientation";
import type { Button } from "../os/types";
import { useStore } from "../store/profile";

/**
 * Accessibility / small-device view: both screens drawn flat at the largest
 * integer-friendly scale, with on-screen buttons. Input maps 1:1 to logical pixels.
 */
export function FlatView() {
  const orientation = useStore((s) => s.orientation);
  const model = useStore((s) => s.hardware.model);
  const book = orientation !== "normal";
  const width = book ? SCREEN_H : SCREEN_W;
  const height = book ? SCREEN_W : SCREEN_H;
  const flatRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLCanvasElement>(null);
  const botRef = useRef<HTMLCanvasElement>(null);

  useLayoutEffect(() => {
    const view = flatRef.current;
    const hud = document.querySelector(".hud");
    if (!view || !hud) return;
    const update = () => view.style.setProperty("--flat-hud-bottom", `${hud.getBoundingClientRect().bottom + 8}px`);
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

  const btn = (b: Button, label: string = b) => (
    <button
      className={`pad pad-${b.toLowerCase()}`}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        system.button(b, true);
      }}
      onPointerUp={() => system.button(b, false)}
      onPointerCancel={() => system.button(b, false)}
      aria-label={b}
    >
      {label}
    </button>
  );

  return (
    <div ref={flatRef} className={book ? `flat flat-book flat-${orientation}` : "flat"}>
      <div className="flat-screen-area">
        <div className="flat-screens">
          <canvas ref={topRef} width={width} height={height} className="flat-screen" data-testid="flat-top" />
          <canvas ref={botRef} width={width} height={height} className="flat-screen touch" data-testid="flat-bottom" />
        </div>
      </div>
      <div className="flat-controls">
        <div className="dpad">
          {btn("UP", "▲")}
          {btn("LEFT", "◀")}
          {btn("RIGHT", "▶")}
          {btn("DOWN", "▼")}
        </div>
        <div className="sys">
          {btn("SELECT", "select")}
          {btn("START", "start")}
        </div>
        <div className="face">
          {btn("X")}
          {btn("Y")}
          {btn("A")}
          {btn("B")}
        </div>
      </div>
    </div>
  );
}
