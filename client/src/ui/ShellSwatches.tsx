import { MODEL_SHELLS, isCustomShell, resolveShell } from "../hardware/palettes";
import type { ConsoleModel } from "../store/profile";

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
