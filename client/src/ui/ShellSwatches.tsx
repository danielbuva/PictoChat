import { useLayoutEffect, useRef, type RefObject } from "react";
import { MODEL_NAMES, MODEL_SHELLS, isCustomShell, resolveShell } from "../hardware/palettes";
import { useStore, type ConsoleModel } from "../store/profile";
import { prefersReducedMotion } from "../motion/tokens";
import { panelMotionReady } from "./panelMotion";

export function ShellSwatches({ model, shell, select }: { model: ConsoleModel; shell: string; select(shell: string): void }) {
  const choices = Object.entries(MODEL_SHELLS[model]);
  if (isCustomShell(shell)) choices.unshift([shell, resolveShell(model, shell)]);
  return <div className="shell-swatches" role="group" aria-label="Console colour">
    {choices.map(([id, palette]) => {
      const secondary = palette.lower ?? palette.inner ?? palette.shell;
      return <button key={id} type="button" data-testid={`console-shell-${id}`}
        aria-label={palette.name} title={palette.name} aria-pressed={id === shell}
        style={{ background: secondary === palette.shell ? secondary : `linear-gradient(135deg, ${palette.shell} 50%, ${secondary} 50%)` }}
        onClick={() => select(id)} />;
    })}
  </div>;
}

const MODELS: readonly ConsoleModel[] = ["phat", "lite", "dsi", "dsixl"];

export function ConsoleChoices({
  modelPicker,
}: {
  modelPicker: RefObject<HTMLButtonElement | null>;
}) {
  const view = useStore((s) => s.view);
  const hw = useStore((s) => s.hardware);
  const setHardware = useStore((s) => s.setHardware);
  const rail = useRef<HTMLDivElement>(null);
  const previous = useRef(hw.model);
  const active = MODELS.indexOf(hw.model);
  useLayoutEffect(() => {
    void panelMotionReady.then(() => {
      const track = rail.current;
      if (!track) return;
      track.scrollTo({
        left: active < 2 ? 0 : track.scrollWidth,
        behavior: previous.current === hw.model || prefersReducedMotion() ? "instant" : "smooth",
      });
      previous.current = hw.model;
    });
  }, [active, hw.model]);
  const warmPicker = (model: ConsoleModel) => {
    if (view === "3d" && model !== hw.model)
      void import("../hardware/loadModel")
        .then(({ warmModelPicker }) => warmModelPicker(hw.model, model))
        .catch(() => {});
  };
  return (
    <>
      <div className="model-picker">
        <button type="button" className="model-step" aria-label="Previous console model" disabled={active === 0}
          onClick={() => setHardware({ model: MODELS[active - 1] })}>‹</button>
        <div className="console-models model-rail" role="group" aria-label="Console model" ref={rail}>
          {MODELS.map((id) => (
            <button
              key={id}
              type="button"
              ref={id === hw.model ? modelPicker : undefined}
              aria-pressed={id === hw.model}
              data-state={id === hw.model ? "selected" : undefined}
              data-testid={`console-model-${id}`}
              onPointerEnter={() => warmPicker(id)}
              onFocus={() => warmPicker(id)}
              onClick={() => setHardware({ model: id })}
            >
              {MODEL_NAMES[id]}
            </button>
          ))}
        </div>
        <button type="button" className="model-step" aria-label="Next console model" disabled={active === MODELS.length - 1}
          onClick={() => setHardware({ model: MODELS[active + 1] })}>›</button>
      </div>
      <ShellSwatches
        model={hw.model}
        shell={hw.shell}
        select={(shell) => setHardware({ shell })}
      />
    </>
  );
}
