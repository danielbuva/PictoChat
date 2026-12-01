# Backlog

Short, actionable, ordered. ✅ = done, ⬜ = todo.

## Phase 1–2 — Revive + vertical slice
- ✅ Replace the one-commit Vite 4/R3F 8 prototype with a TypeScript monorepo (`shared`, `server`, `client`), Vite 8, React 19, R3F 9
- ✅ Remove the unlicensed `nintendo.glb` (no provenance or license); all hardware geometry is procedural/original
- ✅ 256×192 canvas-backed screens, nearest-filtered, shared by the 3D and flat views
- ✅ Capture-phase touch bridge: screen input never rotates the camera; plane projection keeps strokes continuous
- ✅ Virtual OS (power, sleep via lid, app routing), boot → menu → PictoChat / Settings
- ✅ WebSocket hub: invite sessions → rooms A–D × 16 seats, seq ordering, id de-dupe, rate limit, resume
- ✅ Two real browsers exchange drawings (Playwright, Chromium + WebKit)

## Phase 3 — PictoChat parity
- ✅ Hand-authored bitmap font; authentic keyboard pages; drag-and-drop keys
- ✅ Authentic bottom-screen layout, log rendering + scroll animation, room select, banners
- ✅ COPY of any scrolled-to message; DSi rainbow pen
- ✅ `docs/PARITY.md` matrix
- ✅ Network edge cases: full rooms, reconnect, room switching, malicious payloads (unit + e2e)
- ✅ Client-side mute/block, server report log

## Phase 4 — Console experience
- ✅ Health-and-safety-style boot, DS Lite menu with clock/calendar, settings (user, date/time), first-boot setup
- ✅ Hardware model polish: proportions, hinge drag, button feedback, LEDs, volume, stylus, responsive camera

## Phase 5 — Customization
- ✅ Hardware models: original DS, DSi, DSi XL (procedural), per-model colours, live swap
- ✅ Charms (5), wrist straps (2), stickers (6); cord physics; persisted
- ⬜ DSi system menu (model-specific) and DSi PictoChat details beyond the rainbow pen
- ⬜ Shell/button/stylus variants as an in-world "case" drawer instead of HUD selects
- ✅ Smooth tube strap; stylus drag-out; phone close-up play camera

## Phase 6 — Flagship
- ✅ Dockerfile + fly.toml, `/health`
- ✅ Off-console people panel: mute + report
- ⬜ Perf: precompressed (br/gzip) assets, lazy-load the 3D scene, same-frame ink redraw (measured 47 ms median pen→ink)
- ✅ Japanese kana keyboard page; tap a member to view their personal message
- ⬜ Move the member bar to the top of the touch screen as in the manual (needs re-laying out the board and updating touch coordinates)
- ⏸ Deploy a public demo — deferred by owner; local only for now (Dockerfile + fly.toml ready)
- ✅ Performance benchmarks — `scripts/bench`, `docs/PERFORMANCE.md`
- ⬜ README with screenshots/recording, architecture + case study, attribution, limitations
