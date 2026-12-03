/** Pixels the HUD occupies at the top / bottom edge of the play camera. */
export function hudInsets() {
  const h = window.innerHeight;
  let top = 12;
  let bottom = 20;
  for (const el of document.querySelectorAll(".hud, .session, .disclaimer")) {
    const r = el.getBoundingClientRect();
    if (r.height === 0) continue;
    if (r.top + r.height / 2 < h / 2) top = Math.max(top, r.bottom);
    else bottom = Math.max(bottom, h - r.top);
  }
  return { top: top + 10, bottom: bottom + 8, side: 14 };
}
