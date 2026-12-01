import { useEffect, useRef } from "react";
import { SCREEN_H, SCREEN_W } from "@pictochat/shared";
import { system } from "../os/System";
import { pollGamepads } from "../input/keyboard";
import type { Button } from "../os/types";

/**
 * Accessibility / small-device view: both screens drawn flat at the largest
 * integer-friendly scale, with on-screen buttons. Input maps 1:1 to logical pixels.
 */
export function FlatView() {
  const topRef = useRef<HTMLCanvasElement>(null);
  const botRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const unsubscribe = ([
      [topRef.current, system.screens.top],
      [botRef.current, system.screens.bottom],
    ] as const).map(([canvas, screen]) => {
      const ctx = canvas?.getContext("2d");
      if (!ctx) return;
      ctx.imageSmoothingEnabled = false;
      const present = () => ctx.drawImage(screen.canvas, 0, 0);
      present();
      return screen.onPresent(present);
    });

    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      pollGamepads(system);
      system.frame(Math.min(0.05, Math.max(0, (now - last) / 1000)), now);
      last = now;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      for (const dispose of unsubscribe) dispose?.();
    };
  }, []);

  useEffect(() => {
    const c = botRef.current!;
    let active: number | null = null;
    const map = (e: PointerEvent) => {
      const r = c.getBoundingClientRect();
      return { x: ((e.clientX - r.left) / r.width) * SCREEN_W, y: ((e.clientY - r.top) / r.height) * SCREEN_H, timeStamp: e.timeStamp };
    };
    const down = (e: PointerEvent) => {
      if (active !== null || e.button > 0) return;
      active = e.pointerId;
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
      system.touch(e.type === "pointerup" ? { phase: "up", ...map(e) } : { phase: "cancel", x: -1, y: -1 });
      system.flushTouch();
    };
    // Capture listeners run before target observers, matching the 3D touch bridge.
    c.addEventListener("pointerdown", down, true);
    c.addEventListener("pointermove", move, true);
    c.addEventListener("pointerup", finish, true);
    c.addEventListener("pointercancel", finish, true);
    c.addEventListener("lostpointercapture", finish, true);
    return () => {
      if (active !== null) system.touch({ phase: "cancel", x: -1, y: -1 });
      c.removeEventListener("pointerdown", down, true);
      c.removeEventListener("pointermove", move, true);
      c.removeEventListener("pointerup", finish, true);
      c.removeEventListener("pointercancel", finish, true);
      c.removeEventListener("lostpointercapture", finish, true);
    };
  }, []);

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
    <div className="flat">
      <div className="flat-screens">
        <canvas ref={topRef} width={SCREEN_W} height={SCREEN_H} className="flat-screen" data-testid="flat-top" />
        <canvas ref={botRef} width={SCREEN_W} height={SCREEN_H} className="flat-screen touch" data-testid="flat-bottom" />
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
