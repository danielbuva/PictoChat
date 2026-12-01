import { useEffect, useRef } from "react";
import { SCREEN_H, SCREEN_W } from "@pictochat/shared";
import { system } from "../os/System";
import { pollGamepads } from "../input/keyboard";
import type { Button } from "../os/types";
import { useSystemSnapshot } from "../hardware/Stage";

/**
 * Accessibility / small-device view: both screens drawn flat at the largest
 * integer-friendly scale, with on-screen buttons. Input maps 1:1 to logical pixels.
 */
export function FlatView() {
  const topRef = useRef<HTMLCanvasElement>(null);
  const botRef = useRef<HTMLCanvasElement>(null);
  useSystemSnapshot();

  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const draw = () => {
      const now = performance.now();
      pollGamepads(system);
      system.frame(Math.min(0.05, (now - last) / 1000), now);
      last = now;
      for (const [ref, scr] of [
        [topRef, system.screens.top],
        [botRef, system.screens.bottom],
      ] as const) {
        const c = ref.current?.getContext("2d");
        if (!c) continue;
        c.imageSmoothingEnabled = false;
        c.globalAlpha = 1;
        c.drawImage(scr.canvas, 0, 0);
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    const c = botRef.current!;
    let active: number | null = null;
    const map = (e: PointerEvent) => {
      const r = c.getBoundingClientRect();
      return { x: ((e.clientX - r.left) / r.width) * SCREEN_W, y: ((e.clientY - r.top) / r.height) * SCREEN_H };
    };
    const down = (e: PointerEvent) => {
      if (active !== null) return;
      active = e.pointerId;
      c.setPointerCapture(e.pointerId);
      e.preventDefault();
      system.touch({ phase: "down", ...map(e) });
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId !== active) return;
      for (const ev of e.getCoalescedEvents?.() ?? [e]) system.touch({ phase: "move", ...map(ev) });
    };
    const up = (e: PointerEvent) => {
      if (e.pointerId !== active) return;
      system.touch({ phase: "up", ...map(e) });
      active = null;
    };
    c.addEventListener("pointerdown", down);
    c.addEventListener("pointermove", move);
    c.addEventListener("pointerup", up);
    c.addEventListener("pointercancel", up);
    return () => {
      c.removeEventListener("pointerdown", down);
      c.removeEventListener("pointermove", move);
      c.removeEventListener("pointerup", up);
      c.removeEventListener("pointercancel", up);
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
