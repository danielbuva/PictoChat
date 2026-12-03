import { useThree } from "@react-three/fiber";
import { useLayoutEffect, useMemo } from "react";
import { pollGamepads } from "../input/keyboard";
import { system } from "../os/System";

export interface ConsoleFrameLoop {
  dirty: boolean;
  moving: boolean;
  requested: boolean;
  invalidate(): void;
  request(): void;
}

/** Sample display cadence with the same windows and bounds as the Stage's previous monitor. */
function monitorDpr(update: (dpr: number) => void) {
  const maxDpr = () => Math.min(2, window.devicePixelRatio || 1);
  let dpr = maxDpr();
  let sampleStart = 0;
  let frames = 0;
  let refresh = 0;
  let adjustments = 0;
  const samples: number[] = [];
  return (now: number) => {
    if (adjustments > 4) return;
    if (frames === 0) sampleStart = now;
    frames++;
    const duration = now - sampleStart;
    if (duration < 250) return;
    const fps = Math.round(frames * 1000 / duration);
    frames = 0;
    refresh = Math.max(refresh, fps);
    samples.push(fps);
    if (samples.length < 10) return;
    const [low, high] = refresh > 90 ? [55, 85] : [40, 55];
    const lower = samples.filter((value) => value < low).length;
    const higher = samples.filter((value) => value >= high).length;
    samples.length = 0;
    if (lower <= 7 && higher <= 7) return;
    adjustments++;
    const next = adjustments > 4 ? 1 : lower > 7 ? Math.max(1, dpr - 0.5) : Math.min(maxDpr(), dpr + 0.5);
    if (next !== dpr) {
      dpr = next;
      update(next);
    }
  };
}

/** Advance the virtual console at display cadence independently of WebGL draws. */
export function useConsoleFrameLoop() {
  const { advance, clock, gl, setDpr } = useThree();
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
    const sampleDpr = monitorDpr((dpr) => { setDpr(dpr); frame.invalidate(); });
    let last = performance.now();
    let raf = requestAnimationFrame(tick);
    function tick(now: number) {
      raf = requestAnimationFrame(tick);
      const elapsed = (now - start) / 1000;
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      pollGamepads(system);
      system.frame(dt, elapsed * 1000);
      sampleDpr(now);
      if (frame.requested || frame.moving || system.power === "sleep" || system.activeAppId === "game") {
        frame.requested = false;
        frame.moving = false;
        advance(elapsed);
      } else {
        // A button pressed after a long idle still starts with a single-frame delta.
        clock.elapsedTime = elapsed;
      }
    }
    return () => {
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
  }, [advance, clock, frame, gl, setDpr]);
  return frame;
}
