import { useEffect, useRef, useState, type PointerEvent } from "react";
import { COMPOSE_H, COMPOSE_W, INK_COLORS, decodeBitmap, encodeBitmap, trimToLines, type InkBitmap } from "@dualscreen/shared";
import { Composer } from "../apps/picturechat/composer";
import type { Drawing as DrawingData } from "./usePublicRoom";

const ink = INK_COLORS.map((color) => color[0] === "#" ? parseInt(color.slice(1), 16) : 0);

function paint(canvas: HTMLCanvasElement, { w, h, px }: InkBitmap) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const image = ctx.createImageData(w, h);
  for (let i = 0; i < px.length; i++) {
    const color = ink[px[i]];
    const p = i * 4;
    image.data[p] = color >> 16;
    image.data[p + 1] = (color >> 8) & 255;
    image.data[p + 2] = color & 255;
    image.data[p + 3] = px[i] ? 255 : 0;
  }
  ctx.putImageData(image, 0, 0);
}

export function Drawing({ drawing, nickname }: { drawing: DrawingData; nickname: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const bitmap = decodeBitmap(drawing.data, drawing.w, drawing.h);
    if (canvas.current && bitmap) paint(canvas.current, bitmap);
  }, [drawing]);
  return <canvas ref={canvas} className="public-ink" width={drawing.w} height={drawing.h}
    role="img" aria-label={`Drawing by ${nickname}`} />;
}

export function DrawingPad({ sent, busy, postingPaused, send }: {
  sent: string; busy: boolean; postingPaused: boolean; send(drawing: Omit<DrawingData, "text">): void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const composer = useRef<Composer>(null);
  if (!composer.current) composer.current = new Composer();
  const board = composer.current;
  const activePointer = useRef<number | null>(null);
  const [hasInk, setHasInk] = useState(false);
  const [tool, setTool] = useState<"pen" | "eraser">("pen");
  const [cursor, setCursor] = useState({ x: 10, y: 10 });
  const [keyFocus, setKeyFocus] = useState(false);
  const [problem, setProblem] = useState("");

  function refresh() {
    if (canvas.current) paint(canvas.current, board.bitmap);
    setHasInk(!board.isEmpty());
  }

  useEffect(() => {
    board.clear();
    if (canvas.current) paint(canvas.current, board.bitmap);
    setHasInk(false);
  }, [board, sent]);

  function point(event: PointerEvent<HTMLCanvasElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(COMPOSE_W - 1, (event.clientX - box.left) * COMPOSE_W / box.width)),
      y: Math.max(0, Math.min(COMPOSE_H - 1, (event.clientY - box.top) * COMPOSE_H / box.height)),
    };
  }

  function finish(event: PointerEvent<HTMLCanvasElement>) {
    if (event.pointerId !== activePointer.current) return;
    activePointer.current = null;
    board.strokeEnd();
  }

  return <section aria-labelledby="public-drawing-heading">
    <h3 id="public-drawing-heading">Draw a message</h3>
    <div className="public-paper">
      <canvas ref={canvas} width={COMPOSE_W} height={COMPOSE_H} tabIndex={0} aria-label="Drawing pad"
        aria-describedby="drawing-help"
        onFocus={() => setKeyFocus(true)} onBlur={() => setKeyFocus(false)}
        onPointerDown={(event) => {
          if (busy || activePointer.current !== null || event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          activePointer.current = event.pointerId;
          board.size = "thick";
          board.tool = tool;
          const p = point(event);
          board.strokeStart(p.x, p.y);
          setProblem("");
          refresh();
        }}
        onPointerMove={(event) => {
          if (event.pointerId !== activePointer.current) return;
          const p = point(event);
          board.strokeMove(p.x, p.y);
          refresh();
        }}
        onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}
        onKeyDown={(event) => {
          if (busy) return;
          const step = event.shiftKey ? 8 : 2;
          const moves: Record<string, [number, number]> = {
            ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step],
          };
          if (event.key === " ") {
            board.tool = tool;
            board.size = "thick";
            board.strokeStart(cursor.x, cursor.y);
            board.strokeEnd();
            refresh();
            setProblem("");
          } else if (Object.hasOwn(moves, event.key)) {
            const [x, y] = moves[event.key];
            setCursor({
              x: Math.max(0, Math.min(COMPOSE_W - 1, cursor.x + x)),
              y: Math.max(0, Math.min(COMPOSE_H - 1, cursor.y + y)),
            });
          } else return;
          event.preventDefault();
        }} />
      {keyFocus && <span className="public-cursor" style={{ left: `${100 * cursor.x / COMPOSE_W}%`, top: `${100 * cursor.y / COMPOSE_H}%` }} aria-hidden="true" />}
    </div>
    <p className="public-note" id="drawing-help">Draw with a pointer or touch. With the keyboard, use arrow keys to move and Space to mark.</p>
    <div className="public-actions">
      <button type="button" aria-pressed={tool === "eraser"} disabled={busy} onClick={() => setTool(tool === "pen" ? "eraser" : "pen")}>Eraser</button>
      <button type="button" disabled={!hasInk || busy} onClick={() => { board.clear(); refresh(); setProblem(""); }}>Clear</button>
      <button type="button" className="public-primary" disabled={!hasInk || busy || postingPaused} onClick={() => {
        const bitmap = trimToLines(board.bitmap);
        const data = encodeBitmap(bitmap);
        if (data.length > 8192) {
          setProblem("This drawing has too much detail. Erase some ink and try again.");
          return;
        }
        setProblem("");
        send({ w: bitmap.w, h: bitmap.h, data });
      }}>Send drawing</button>
    </div>
    {problem && <p role="alert">{problem}</p>}
  </section>;
}
