import manifest from "./consolePosters.json";
import type { ConsoleModel } from "../store/profile";

const posters = manifest as readonly {
  suffix: string;
  width: number;
  minWidth: Partial<Record<ConsoleModel, number>>;
  height: number;
  insets: ReturnType<typeof hudInsets>;
}[];

/** Pixels the HUD occupies at the top / bottom edge of the play camera. */
function hudInsets() {
  const shell = document.querySelector(".app")?.getBoundingClientRect();
  const h = shell?.height ?? window.innerHeight;
  const y = shell?.top ?? 0;
  let top = 12;
  let bottom = 20;
  for (const el of document.querySelectorAll(".hud")) {
    const r = el.getBoundingClientRect();
    if (r.height === 0) continue;
    if (r.top - y + r.height / 2 < h / 2) top = Math.max(top, r.bottom - y);
    else bottom = Math.max(bottom, h - r.top + y);
  }
  // Retain the compact desktop console framing after removing the separate strips.
  if (innerWidth > 640 && innerWidth <= 1024 && h >= 480) top = Math.max(top, 116);
  return { top: top + 10, bottom: bottom + 8, side: 14 };
}

export function posterLayout(model: ConsoleModel) {
  const width = innerWidth;
  const height = innerHeight;
  const insets = hudInsets();
  let stock: (typeof posters)[number] | undefined;
  // Match minor desktop font differences by giving the live camera the same
  // safe padding as the stock frame. A new row requires its own artboard.
  let extra = width > 640 ? 4 : 0;
  for (const poster of posters) {
    const minWidth = poster.minWidth[model];
    const crop = poster.width - width;
    if (poster.height !== height || !minWidth || width < minWidth || crop < 0 || crop % 2 || poster.insets.side !== insets.side) continue;
    const top = poster.insets.top - insets.top;
    const bottom = poster.insets.bottom - insets.bottom;
    const padding = top + bottom;
    if (top < 0 || bottom < 0 || padding > extra) continue;
    stock = poster;
    if (!padding) break;
    extra = padding;
  }
  return { insets: stock?.insets ?? insets, stock };
}
