# Backlog

Short, actionable, ordered. ✅ = done, 🔄 = in progress, ⬜ = todo.

## Phase 1–2 — Revive + vertical slice
- ✅ Replace the one-commit Vite 4/R3F 8 prototype with a TypeScript monorepo (`shared`, `server`, `client`), Vite 8, React 19, R3F 9
- ✅ Remove the unlicensed `nintendo.glb` (no provenance or license); all hardware geometry is procedural/original
- ✅ 256×192 canvas-backed screens, nearest-filtered, shared by the 3D and flat views
- ✅ Capture-phase touch bridge: screen input never rotates the camera; plane projection keeps strokes continuous
- ✅ Virtual OS (power, sleep via lid, app routing), boot → menu → PictoChat / Settings
- ✅ WebSocket hub: invite sessions → rooms A–D × 16 seats, seq ordering, id de-dupe, rate limit, resume
- ✅ Two real browsers exchange drawings (Playwright, Chromium + WebKit)

## Phase 3 — PictoChat parity
- 🔄 Hand-authored bitmap font; authentic keyboard pages; drag-and-drop keys
- 🔄 Authentic bottom-screen layout, log rendering + scroll animation, room select, banners
- 🔄 COPY of any scrolled-to message; DSi rainbow pen
- 🔄 `docs/PARITY.md` matrix
- 🔄 Network edge cases: full rooms, reconnect, room switching, malicious payloads (unit + e2e)
- 🔄 Client-side mute/block, server report log

## Phase 4 — Console experience
- 🔄 Health-and-safety-style boot, DS Lite menu with clock/calendar, settings (user, date/time), first-boot setup
- 🔄 Hardware model polish: proportions, hinge drag, button feedback, LEDs, volume, stylus, responsive camera

## Phase 5 — Customization
- ⬜ Hardware models: original DS, DSi (DSi menu + rainbow pen), DSi XL
- ⬜ Shell/button/stylus variants UI on the console itself (a "case" drawer, not a web form)
- ⬜ Charms: 3D objects on model-specific strap holes, verlet chain with damping, small original charm set
- ⬜ Stickers, wrist straps

## Phase 6 — Flagship
- 🔄 Dockerfile + fly.toml, `/health`
- ⬜ Deploy a public demo (needs owner decision: hosting account/cost)
- ⬜ Performance benchmarks (fps, load size, draw latency, message latency) — script + recorded results
- ⬜ README with screenshots/recording, architecture + case study, attribution, limitations
