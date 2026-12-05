import { useThree } from "@react-three/fiber";
import { useLayoutEffect, useMemo } from "react";
import { frameGovernor } from "../graphics/policy";
import { setAutomatic, useGraphics } from "../graphics/store";
import { pollGamepads } from "../input/keyboard";
import { system } from "../os/System";

export interface ConsoleFrameLoop {
  dirty: boolean;
  moving: boolean;
  requested: boolean;
  invalidate(): void;
  request(): void;
}

/** Advance the virtual console at display cadence independently of WebGL draws. */
export function useConsoleFrameLoop() {
  const { advance, clock, gl } = useThree();
  const frame = useMemo<ConsoleFrameLoop>(() => {
    const loop = {
      dirty: true, moving: false, requested: true,
      invalidate: () => { loop.dirty = true; loop.requested = true; },
      request: () => { loop.requested = true; },
    };
    return loop;
  }, []);
  useLayoutEffect(() => {
    const unsubscribe = [system.subscribe(frame.request), system.screens.top.onPresent(frame.request), system.screens.bottom.onPresent(frame.request)];
    const canvas = gl.domElement;
    const pointers = new Set<number>();
    const down = (event: PointerEvent) => { pointers.add(event.pointerId); frame.request(); };
    const move = (event: PointerEvent) => { if (pointers.has(event.pointerId)) frame.request(); };
    const up = (event: PointerEvent) => { if (pointers.delete(event.pointerId)) frame.request(); };
    const blur = () => { if (pointers.size) frame.request(); pointers.clear(); };
    canvas.addEventListener("pointerdown", down, true);
    canvas.addEventListener("wheel", frame.request, { passive: true });
    canvas.addEventListener("webglcontextrestored", frame.invalidate);
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    window.addEventListener("blur", blur);

    const start = performance.now() - clock.elapsedTime * 1000;
    let governor = frameGovernor();
    let lastBusy = 0;
    let nextDraw = 0;
    let gpuTimer: ReturnType<typeof setTimeout> | undefined;
    const detect = () => {
      clearTimeout(gpuTimer);
      if (useGraphics.getState().prefs.preset !== "auto" || useGraphics.getState().ceiling === "low") return;
      gpuTimer = setTimeout(() => {
        void import("../graphics/gpu").then(({ classifyGpu }) => classifyGpu(gl.getContext())).catch(() => {});
      }, 2500);
    };
    detect();
    const settings = useGraphics.subscribe((state, prev) => {
      if (state.prefs.preset !== prev.prefs.preset) {
        governor = frameGovernor();
        detect();
      }
      nextDraw = 0;
      frame.invalidate();
    });
    let last = performance.now();
    let raf = requestAnimationFrame(tick);
    function tick(now: number) {
      raf = requestAnimationFrame(tick);
      const elapsed = (now - start) / 1000;
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      pollGamepads(system);
      system.frame(dt, elapsed * 1000);
      const { effective, automatic, ceiling, prefs } = useGraphics.getState();
      if (frame.requested || frame.moving || system.power === "sleep" || system.activeAppId === "game") {
        if (prefs.preset === "auto" && !document.hidden) {
          const recommended = governor(now, lastBusy ? now - lastBusy : 0, automatic, ceiling);
          if (recommended !== automatic) setAutomatic(recommended);
        }
        lastBusy = now;
        if (now + 0.5 < nextDraw) return;
        const period = 1000 / effective.fps;
        nextDraw = nextDraw && now < nextDraw + period ? nextDraw + period : now + period;
        frame.requested = false;
        frame.moving = false;
        advance(elapsed);
      } else {
        // A button pressed after a long idle still starts with a single-frame delta.
        lastBusy = 0;
        nextDraw = 0;
        clock.elapsedTime = elapsed;
      }
    }
    return () => {
      settings();
      clearTimeout(gpuTimer);
      cancelAnimationFrame(raf);
      for (const detach of unsubscribe) detach();
      canvas.removeEventListener("pointerdown", down, true);
      canvas.removeEventListener("wheel", frame.request);
      canvas.removeEventListener("webglcontextrestored", frame.invalidate);
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
      window.removeEventListener("blur", blur);
    };
  }, [advance, clock, frame, gl]);
  return frame;
}
