# v1.0 goal brief

The full instructions behind the autonomous goal: ship the virtual handheld as a public v1.0, then keep building the product vision in [VISION.md](VISION.md).

You are the lead engineer and orchestrator for this repository (GitHub: danielbuva/PictoChat, public). Work on branch `revive/vertical-slice` (PR https://github.com/danielbuva/PictoChat/pull/1) until v1.0 ships, then on `main`.

Work autonomously and keep going. Do not stop after a plan, report or roadmap. When something needs the owner (credentials, a third party's approval, a physical-device test), record it in `docs/OWNER_ACTIONS.md` with exactly what is needed, then continue with other work.

## Starting state

- Local commits on `revive/vertical-slice` ending at `963aff7` (performance and perceived-speed work) were reviewed and passed vitest, typecheck, build and Playwright. They may not be pushed yet.
- The working tree may still hold uncommitted iPhone fixes from the previous session: `client/src/apps/pictochat/{PictoChatApp.ts,net.ts}`, `client/src/input/{touchBridge.ts,nativeTouchPan.ts}`, `client/src/ui/FlatView.tsx` and their tests. Verify, finish and commit them first, then push.
- This brief and `docs/VISION.md` may also be uncommitted. Commit them.
- Read README.md and everything in `docs/` (ARCHITECTURE, ROADMAP, BACKLOG, PARITY, PERFORMANCE, EMULATORS, LICENSES, DEVICE_CHECKLIST, CASE_STUDY) before planning.

## How you work

- Act as the orchestrator. Break work into independent tasks and delegate them to subagents running in parallel, each in its own git worktree or branch, with a clear brief and definition of done. Integrate, review and verify their results yourself before merging. Never let two agents edit the same files at the same time.
- For 3D work (hardware models, materials, hinges and detents, animation, accessories, environments, LODs), you may call Astra-level subagents. Choose each agent's reasoning effort yourself: high for 3D accuracy, architecture, security, networking and data migrations; lower for mechanical edits, docs and test boilerplate.
- Commit small, coherent changes with evidence in the message. Push to origin after each change passes the gates below. Never force-push, never rewrite pushed history, never commit secrets.
- Keep PR #1 updated. When every v1.0 release gate passes, merge it to `main` and deploy production from `main`. Deploy preview builds from branches.
- Keep `docs/STATUS.md` as the single source of truth. Give every checklist item and every vision feature a status (done / partial / planned / blocked / unverified) and link evidence: tests, benchmarks, commits, screenshots. Update it as you go.

## Non-negotiable rules

### Content and legal

- Never distribute: commercial game ROMs, proprietary BIOS or firmware, commercial game artwork, extracted Nintendo assets (graphics, sounds, fonts, UI), or links to unauthorized downloads. Do not bundle BIOS or firmware in the public app.
- Recreate menus, sounds, typography and apps (PictoChat, the system menus, Flipnote Studio, DSi Camera, DSi Sound) as original work that evokes the originals. Never extract or copy them.
- No server-side uploading, processing, hosting or distribution of game files. Imported games, saves, BIOS and firmware stay on the user's device.
- Never put game filenames, hashes, artwork, save contents or other library details into analytics, multiplayer traffic, bug reports or our servers. The only exception is RetroAchievements: when a user explicitly connects their account, game identification goes directly from their browser to RetroAchievements as its protocol requires. Disclose this in the privacy page.
- Do not scrape artwork from external databases. Development-only test fixtures must be properly licensed and must never reach the production library or public assets.
- GPL: compiling a GPL core to WebAssembly does not remove its obligations. Keep COPYING, notices, the source offer and the reproducible build next to every shipped core.
- Repository licence: the owner has chosen GPL-3.0-or-later. In your first commit, add a LICENSE file with the full GPL-3.0 text, set `"license": "GPL-3.0-or-later"` in every package.json, update README and `docs/LICENSES.md` (remove the open-decision note), and point the licences page and source offer to this repository.
- Keep the unofficial, independent nature clear everywhere: footer, about page, store metadata. Use Nintendo names only to describe what is recreated.
- Reference photos the owner has outside the repo must never be committed. Use published dimensions and record your sources in docs.

### Honesty

- Never fabricate verification. Desktop, headless or throttled runs are labelled simulations and are never presented as phone results. Physical-device checks go in `docs/DEVICE_CHECKLIST.md` as pending until the owner runs them.

### Safety and privacy

- Communication works without an account. Collect the minimum personal data.
- Public rooms are opt-in and separate from private sessions, with blocking, muting, reporting and abuse protections (see v1.0 below). Assume minors may use the app.
- No third-party trackers. Any telemetry is first-party, aggregate, opt-out, and free of personal or game data.

## Engineering priorities

Performance, low memory, small downloads, and broad platform support come first, in this order of platforms: iOS Safari, Android Chrome, desktop Chrome, Safari, Firefox and Edge.

- Establish baselines, then enforce budgets in CI, failing on regressions over 5% without a written justification:
  - compressed bytes for the first view (flat and 3D), per model, and per feature chunk;
  - time to first console pixel, time to the final model, and model-switch response;
  - JS heap and an estimate of GPU memory;
  - frame time at idle, while drawing, and during play;
  - emulator speed.
- Lazy-load every feature. The default experience must never pay for environments, apps, achievements, social features or emulator cores it isn't using.
- The current look on the High preset is the baseline. Deliberate accuracy improvements are welcome when documented with before/after renders (`scripts/model-views.mjs --freeze-clock --camera-file`). Accidental changes are regressions.
- Verification gates before every push: vitest, typecheck, build, Playwright on chromium and webkit (`E2E_PORT=8991 npx playwright test`), the size budgets, plus the visual and benchmark checks relevant to what you changed.

## Do first (from the latest review)

1. The inline startup preload script (`savedConsolePreloads` in `client/vite.config.ts`) exits when there are no saved settings. First-time visitors (default 3D view, DS Lite) therefore get no preload. Treat missing settings as the defaults.
2. The lightweight preview bodies are 268–688 KB compressed per model, too heavy for a placeholder. Target about 60 KB compressed each: a simplified silhouette with the same materials and screens, keeping the single-frame swap.
3. Startup picture: skip encoding and saving when the stored key already matches. Replace the `@jsquash/webp` wasm fallback (275 KB, downloaded on every Safari visit) with canvas JPEG. Remove the dependency and its licence files if they become unused.
4. Find and remove the 60–68 ms returning-visit FCP regression at 4× CPU.
5. Keep the previously shown model mounted but hidden, memory permitting, so switching back is a one-frame swap. Measure the memory cost.
6. Add a service worker: precache the app shell, the 3D code and the selected model's shapes, so repeat visits are instant and the app works offline. Version it safely, never serve a stale mix of files, and give a clear update path.
7. Add a CSP that allows the inline preload script by hash, plus security headers.
8. Losslessly shrink the final `.meshbin` assets (the DS Lite's 2 MB compressed is now the largest download). High must stay pixel-identical.

## Graphics settings (v1.0)

- Presets: Auto, High (today's look, pixel-identical), Medium, Low, plus an Advanced panel:
  - model detail: final or a real low-detail version of each model, generated from the same builders and good-looking, with a compressed size budget per model;
  - shadows: cached dynamic, contact-only, or off;
  - render resolution / DPR cap;
  - reflection environment resolution, or a static fallback;
  - texture anisotropy;
  - antialiasing;
  - frame-rate cap (60/30);
  - accessory physics quality.
- Auto chooses from GPU tier (detect-gpu is already a dependency), `navigator.deviceMemory`, saveData and measured frame times. It adapts with hysteresis, never flickers, and lets the user override.
- Settings persist and apply without a reload where possible. Measure every preset on throttled desktop and record phone checks as pending.

## Backend

- Use Convex for persistent and shared server state: public rooms and moderation, reports, blocks, invitations and room codes, optional settings sync, shared console configurations, bug reports, and later friends, postcards and showcases.
- Check Convex's current free-tier limits in its documentation, not from memory, and design within them.
- Realtime PictoChat: compare the existing WebSocket relay (`server/`, `fly.toml`) with Convex reactive queries on delivery latency, ordering, reconnection, free-tier cost and operations. Prefer an all-free stack if Convex meets the latency bar; otherwise keep a minimal relay. Record the decision and measurements in `docs/ARCHITECTURE.md`.
- Hosting: choose a host with a free tier that serves the precompressed files, immutable asset caching, custom headers (CSP, plus COOP/COEP if the emulator needs SharedArrayBuffer) and HTTP/2 or later. Document cost and how to roll back.
- Secrets live only in the platforms' environment settings, never in the client or the repo.

## Emulation

- Ship melonDS for v1.0, but treat it as provisional. Keep every emulator behind the existing core interface, so a core can be swapped or added without touching the console, library, saves or input code, and keep saves in a core-neutral format with per-core converters where needed.
- After v1.0, re-run the emulator evaluation in `docs/EMULATORS.md` with reproducible benchmarks under equivalent conditions, standalone and inside the full handheld, on desktop and on phones once device runs are possible. Compare accuracy, sustained full speed, input latency, frame pacing, audio quality, load time, download size, memory and mobile compatibility, then recommend keeping melonDS, replacing it, or offering a choice.
- melonDS does not run Game Boy Advance games. GBA play on the original DS and DS Lite needs a separate core (evaluate mGBA first).
- Confirm every core's licence is compatible with GPL-3.0-or-later before shipping it.

## v1.0 release checklist

This is the definition of done. Each item needs evidence in STATUS.md.

### Virtual hardware

- **Accurate models:** the original DS, DS Lite, DSi and DSi XL match published dimensions within a documented tolerance, with proportions, button layouts, ports, LEDs and slots checked against sources.
- **Convincing materials and animations:** model-specific plastics and finishes; lid, buttons, sliders and stylus animate with physical timing; sounds and haptics (where supported) on interactions.
- **Hinge detents:** the lid pauses at the same angles as each original console. Document the source or measurement for every angle; mark any unknown angle as unverified rather than guessing.
- **Physical controls and cartridges:** every button, the D-pad, L/R, the power slider or button, volume and brightness (model-appropriate), stylus removal, the DS card slot, and the GBA slot on the original DS and DS Lite. Every control has a simple, accessible alternative.
- **Shells, stickers and charms:** authentic colour variants plus custom colours; stickers with placement, rotation, scaling and layering; charms and straps with convincing hanging behaviour.
- **Personalization persistence** across visits, with optional sync, multiple saved configurations, and import/export.

### Communication

- **Complete PictoChat parity** per `docs/PARITY.md`: every row done, or a documented deliberate deviation.
- **Reliable internet multiplayer:** ordered delivery with deduplication, graceful reconnection, presence, measured p95 latency, and a load test of many rooms.
- **Frictionless invitations:** link, QR code and room code; joining needs no account; a deep link opens straight into the room.
- **Local drawing scrapbook:** save, view and export messages and drawings as PNG, stored locally.
- **Public chatroom:** opt-in and separate from private sessions, with a safety notice, rate limits, reporting, blocking and muting, automatic hiding after repeated reports, a moderation queue and tools in Convex, and a content policy page.
- **Mute and block:** per-person, persistent, applied across rooms, and reversible.

### Gaming

- **Optimized browser emulation:** reproducible benchmarks, full speed on reference desktop hardware, and phone results recorded as pending device runs.
- **Local cartridge library.**
- **Reliable save persistence:** automatic, crash-safe, versioned backups, import/export.
- **Controller, keyboard and touchscreen support** with remapping.
- **Offline gameplay.**
- **Graceful handling of bad files.**
- **RetroAchievements:** optional login using RetroAchievements' own token flow (never store the user's password), following its rules for emulators. Enable hardcore mode only where those rules allow it; if their approval is required and missing, ship softcore only or mark it blocked. Never misrepresent unlocks.

### Experience

- **Customizable environment:** a minimal default (always the smallest) plus at least a desk and a bedroom scene, with day/sunset/night lighting, all optional and lazy-loaded.
- **Photography mode:** hide the interface, free camera, lighting presets, capture at a chosen resolution, save locally or share through the system share sheet. Nothing is uploaded to our servers unless the user explicitly shares their own creation.
- **Mobile and desktop usability:** touch targets, orientation and safe areas, plus keyboard and controller navigation.
- **Accessible flat-screen mode:** screen-reader labels, keyboard operation, reduced motion, and WCAG 2.2 AA for the non-retro interface.
- **Fast startup and smooth interaction** within the budgets.
- **Graphics settings** as above.
- **Feedback and bug reports:**
  - an in-app form with category and description;
  - optional diagnostics the user can preview (browser, GPU tier, settings, performance stats, recent errors), scrubbed of nicknames, messages and all game data;
  - an optional screenshot only with explicit consent;
  - sent through a Convex action that opens a GitHub issue on danielbuva/PictoChat with a fine-grained token stored only in Convex;
  - labels, deduplication, rate limits and spam protection;
  - a warning that issues in this public repo are public.
- **Data persistence:** versioned IndexedDB migrations, a `navigator.storage.persist()` request, full backup and restore, storage usage display, and "delete all my data" (local and server).
- **Installable PWA** with offline support for compatible features.
- **Legal pages:** privacy policy, terms, licences and attribution page, GPL source offer, and the unofficial disclaimer.
- **Onboarding:** a first-time visitor reaches a working, chatting console in seconds without an account.

### Release gates

- All of the above done or explicitly deferred with a reason in STATUS.md.
- Cross-browser e2e passes; visual checks pass; budgets hold.
- Security review done: headers, CSP, rate limits, origin checks, dependency audit, abuse tests.
- The GPL-3.0-or-later LICENSE is committed.
- Production deploy with health checks, rollback and backups of Convex data.
- `docs/DEVICE_CHECKLIST.md` lists what the owner must verify on real phones.

## After v1.0

Merge every feature in `docs/VISION.md` into `docs/ROADMAP.md`, including those already done, with status, prerequisites, dependencies and priority (user value, feasibility, quality, readiness). Never drop a feature because it is hard. Then keep building in priority order, shipping behind the same gates, keeping STATUS.md current, and pushing as you go. Expanded social features stay separate from the faithful PictoChat experience.
