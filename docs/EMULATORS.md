# Emulator cores (Milestone 1)

How we chose the Nintendo DS emulation core, with the measurements behind the
choice, and how to reproduce them. Raw results: [`docs/benchmarks/emulators/`](benchmarks/emulators/).

> **Read this first.** Every number here comes from **headless Chromium on a
> desktop Mac** (Apple M2 Pro, 12 threads, 16 GB, macOS 26) driven by
> Playwright. They rank cores against each other under identical workloads;
> they are **not** phone performance. "Metal" = Chromium's ANGLE Metal backend
> on the real GPU; "SwiftShader" = software GL. The cores themselves render in
> software on the CPU, so the GPU only affects our page/3D scene.

## Results (headless desktop Chromium, M2 Pro)

Five cores, identical workloads, worker mode unless noted, 6 s windows.
Files: `standalone.json`, `console.json` (in the virtual console),
`cpu4x.json`, `cpu4x-scene.json`, `graphics.json`, `webkit.json`.
SwiftShader and Metal gave the same core numbers within ~3 % (the cores render
on the CPU); the table shows **Metal**. "× HW" = emulated frames per wall
second ÷ 59.8261.

### Speed — unthrottled (standalone, Metal)

| Workload | melonDS (ours) | melonDS SIMD | melonDS 0.9.3 libretro | DeSmuME 2015 libretro | DeSmuME libretro |
| --- | --- | --- | --- | --- | --- |
| dual-screen-input (2D, synthetic) | 232 fps (3.9×) | 237 (4.0×) | 251 (4.2×) | 350 (5.8×) | 366 (6.1×) |
| stress-3d (3D, synthetic) | 88 (1.48×) | 89 (1.49×) | 89 (1.48×) | 99 (1.65×) | 98 (1.64×) |
| Commercial title A — 3D action *(representative)* | 182 (3.0×) | 185 (3.1×) | 180 (3.0×) | 221 (3.7×) | 219 (3.7×) |
| Commercial title B — 2D adventure *(representative)* | 337 (5.6×) | 348 (5.8×) | 334 (5.6×) | 395 (6.6×) | 480 (8.0×) |

### Throttled to 59.8261 Hz (standalone, Metal)

Every core held 59.7–59.9 fps on every workload with **0 audio underruns**,
0 long tasks and rAF p95 16.7 ms. Core time per frame p50/p95/p99 (ms):
melonDS 6.2/6.7/7.2 (2D), 11.7/12.2/12.3 (stress-3d); DeSmuME 2015
5.0/5.8/6.5, 10.9/11.3/11.5. Title A: melonDS 6.6/8.9/11.5, DeSmuME 2015
6.1/9.3/9.7.

| Measure (dual-screen-input) | melonDS | DeSmuME 2015 | notes |
| --- | --- | --- | --- |
| Input → next paint p50 / p95 | 54.5 / 65.2 ms | 55.2 / 64.4 ms | ~3 emulated frames; the fixture itself adds 1–2 (LAYOUT.md); all cores 51–57 ms p50 |
| Button + touch echo | exact | touch ±1 px | DeSmuME's firmware touch calibration rounds |
| Save round trip (3 writes → fresh core) | ok, 8192 B EEPROM | ok, 634 B `.dsv` | all five cores pass |
| WASM init (fetch+compile+worker) / ROM load | 21 / 42 ms | 18 / 18 ms | title A load: 105 ms vs 108 ms |
| WASM memory (fixture / title A, 128 MiB ROM) | 64 / 293 MiB | 125 / 290 MiB | ROM is held twice in melonDS today (fixable) |

Main-thread JS heap (`performance.memory`, coarse buckets, main thread only):
10 MiB with fixtures, 72–139 MiB with commercial ROMs (the ROM bytes pass
through the page). `measureUserAgentSpecificMemory` is unavailable without
cross-origin isolation.

### Worker vs main thread (Metal, stress-3d)

| | melonDS worker | melonDS main | DeSmuME 2015 worker | DeSmuME 2015 main |
| --- | --- | --- | --- | --- |
| Main-thread event-loop lag p99 (10 ms timer lateness) | 2.8 ms | 25.4 ms | 2.9 ms | 8.6 ms |
| Inside the 3D console scene | 2.8 ms | 24.9 ms | 2.7 ms | 9.0 ms |

Throughput is the same either way; the worker keeps ~12 ms/frame of
emulation off the thread that runs the 3D scene, input and PictureChat's
WebSocket. **Worker mode is the default.**

### In the virtual console (Metal)

Flat view, full 3D scene with three charms + strap at DPR 1 and DPR 2: core
speed within 3 % of standalone (e.g. melonDS stress-3d 86 fps unthrottled,
title A 178 fps), 59.8 fps throttled, 0 underruns, rAF p95 16.7–16.8 ms.
On **SwiftShader** the 3D scene itself drops to rAF p95 133 ms (DPR 1) /
250 ms (DPR 2) while the worker-hosted emulator still runs at 59.8 fps with no
underruns — the scene, not the core, is the bottleneck without a GPU.

### Five minutes in the production console

The `b990c3c` production High scene ran the repository's 3D homebrew fixture
for 300 seconds in headless Chromium on an Apple M2 Pro with Metal. The
runner started recording after 120 emulated frames. It measured 17,949
frames at 59.827 fps, with 30-second rates from 59.806 to 59.838 fps.
The slowest per-window core p95 was 12.0 ms. Worker pacing and presentation
counters reported zero drops, and the WebAssembly memory stayed at 64 MiB.
The audio worklet reported zero underruns, overflows and starved frames
across 112,508 quanta. This measures a single desktop workload.
[Raw samples](benchmarks/emulator-sustained-b990c3c.json)

To repeat, serve a production build created with `VITE_SCENE_HOOK=1 npm run build`.
Use High at 1100 × 760 CSS pixels and DPR 1, open the repository's 3D homebrew
through Games, and keep the page visible. After the frame counter reaches 120,
sample the instrumented core from the browser console.

```js
const { core } = window.__dualscreen.app;
await core.runnerStats(true);
core.resetAudioStats();
for (let sample = 0; sample < 10; sample++) {
  await new Promise(resolve => setTimeout(resolve, 30_000));
  const stats = await core.runnerStats(true);
  console.log({ stats, fps: 1000 * stats.frames / stats.wallMs, audio: await core.audioStats() });
}
```

### Save recovery after desktop browser termination

The normal `ad412ee` build ran the repository’s dual-screen input and EEPROM
homebrew in disposable Chromium and WebKit profiles on macOS. The first two
autosaves committed. The harness held the third strict IndexedDB transaction
open with native reads after its payload, head update and oldest backup delete
requests succeeded. It sent `SIGKILL` to the owned browser process group
before the transaction could commit. In WebKit this covered the test launcher
and browser UI process.

Reopening the same profiles recovered both 8,192 B saves with matching
pre-termination checksums. The game loaded counter 2, resumed ordinary saves,
and committed a new generation 3 with generation 2 as its backup. The test
observed loopback resource requests and no socket connections or network
writes. Device and system-wide power loss remain unverified. [Desktop trace](benchmarks/save-process-loss-ad412ee.json) · [Homebrew fixture](../tests/fixtures/roms/README.md)

### CPU throttled 4× (CDP; core on the main thread — CDP does not slow workers)

| Workload | melonDS | melonDS SIMD | melonDS 0.9.3 | DeSmuME 2015 | DeSmuME |
| --- | --- | --- | --- | --- | --- |
| dual-screen-input unthrottled | 55 fps (0.91×) | 57 (0.95×) | 60 (0.99×) | 81 (1.35×) | 85 (1.43×) |
| ↳ underruns in 6 s throttled | 22 | 21 | 14 | 0 | 0 |
| stress-3d unthrottled | 21 (0.35×) | 21 | 21 | 23 (0.39×) | 24 (0.40×) |
| stress-3d inside 3D scene | 19 (0.32×) | – | – | 22 (0.36×) | – |

(These runs predate a pacer fix, see below; it affects only presentation
figures, not unthrottled fps.) This is a crude proxy: a 4× slower *main
thread* on a desktop is not a phone.

### Graphics variants

- DeSmuME 2× internal resolution (`hires`): stress-3d drops to 50–53 fps
  unthrottled (0.85×) with 22 underruns — not viable even on this desktop.
- melonDS's soft renderer has no upscaling (that needs its OpenGL renderer,
  not built for WebAssembly); its threaded 3D mode needs wasm threads.
- wasm SIMD build of melonDS: +1–3 %.
- Our 3D scene DPR 1 vs 2 (Metal): no measurable effect on the core.

### WebKit (Playwright WebKit, desktop, headless)

Works end to end (worker, AudioWorklet, saves): melonDS 254 fps (2D) /
99 fps (stress-3d), DeSmuME 2015 351 / 109, 59.8 fps throttled, 0 underruns,
latency p50 55 / 53 ms. Desktop WebKit is not iOS Safari.

### Bug found and fixed by the harness

The first matrix showed stress-3d presenting only every second frame at a
steady 59.8 fps emulated (present-gap p95 37 ms). Cause: the pacer computed
the next wake-up from the time *before* emulating a 12 ms frame. Fixed
(`runner.ts`, `pacer.ts`: wait measured after emulation + 8 ms lead);
`standalone`, `console` and `webkit` were re-measured after the fix (melonDS
now presents 86–93 % of stress-3d frames in a worker, 99–100 % on the main
thread; DeSmuME 100 %). Remaining melonDS gaps (p95 ~30 ms) are worth a
closer look in Milestone 4. `cpu4x*` and `graphics` were not re-run.


## Survey (December 2026)

| Project | What it is | WASM | BIOS / firmware | Saves | Threads / SIMD | Activity | Licence | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| [melonDS](https://github.com/melonDS-emu/melonDS) | reference-quality DS/DSi emulator, C++17 | no official build; the core library (`src/`, no Qt) builds with Emscripten in ~30 s with JIT/OpenGL off — **we did** | none needed: FreeBIOS + generated firmware + direct boot; real BIOS/firmware optional | exact: ROM database + `Platform::WriteNDSSave` callback | soft 3D renderer can run on a 2nd thread (needs wasm threads ⇒ COOP/COEP); ARM JIT is x64/ARM64 only | very active (commits weekly, Nov 2026) | GPL-3.0-or-later | **baseline** |
| [pilas-melonds](https://github.com/josepilas/pilas-melonds) | a browser frontend for melonDS (DS + DSi, AudioWorklet, IDBFS, FreeBIOS) | yes, but the repo contains only the **prebuilt** `.wasm`/`.js` (GitHub Pages output), no C++ sources | FreeBIOS | IDBFS | no pthreads, no SIMD | created 2026-05, 5 commits | repo says **MPL-2.0**, but it is a melonDS (GPL-3) derivative with no corresponding source published | not usable: we could not meet GPL source obligations for it; superseded by building melonDS ourselves |
| [DeSmuME](https://github.com/TASEmulators/desmume) | long-standing DS emulator | not upstream | HLE BIOS built in; real files optional | `.dsv` files, save type **auto-detected from the SPI command stream** | multi-core soft rasteriser (threads) | active | GPL-2.0-or-later | strong runner-up (fastest here) |
| [EmulatorJS](https://github.com/EmulatorJS/EmulatorJS) | web frontend around RetroArch (Emscripten) | yes: per-core `*-wasm.data` archives (RetroArch + core) built by [EmulatorJS/build](https://github.com/EmulatorJS/build) with emsdk 3.1.74, served from its CDN | per core | RetroArch save files | optional threaded builds (need COOP/COEP) | active | GPL-3.0 | we measured its three NDS cores **from source** without RetroArch (below) |
| ↳ `melonds` ([EmulatorJS/melonDS](https://github.com/EmulatorJS/melonDS)) | libretro port of **melonDS 0.9.3** (2021 code) | via EmulatorJS | FreeBIOS fallback | `.sav` written by a 2 s wall-clock debounce | — | fork updated 2024-12 | GPL-3.0 | old melonDS; no reason to prefer over upstream |
| ↳ `desmume2015` ([EmulatorJS/desmume2015](https://github.com/EmulatorJS/desmume2015)) | libretro DeSmuME 0.9.11 (2015 snapshot) | via EmulatorJS | HLE | `.dsv` | — | fork updated 2024-01 | GPL-2.0 | fast but frozen in 2015 |
| ↳ `desmume` ([EmulatorJS/desmume](https://github.com/EmulatorJS/desmume)) | libretro current DeSmuME | via EmulatorJS | HLE | `.dsv` | — | fork updated 2024-12 | GPL-2.0 | as fast as desmume2015 here |
| [44670/desmume-wasm](https://github.com/44670/desmume-wasm) | DeSmuME tuned for iPhone/iPad (ds.44670.org) | yes, but **no build script** in the repo (README: "built from this repo, with Emscripten"; the page JS lives only on the site) | HLE | in-memory `.dsv` | single thread; 30 fps mode for older iPhones | last push 2023-10 | GPL-2.0 | stale; exports an `eval()` helper to JS; evidence that DeSmuME is viable on A14/A15 iPhones (author's claims, not measured by us) |
| [js-emulators/desmond](https://github.com/js-emulators/desmond) | embeddable wrapper around desmume-wasm | prebuilt | HLE | – | – | 2022 | GPL | stale, prebuilt only |
| [NooDS](https://github.com/Hydr8gon/NooDS) | fast DS/GBA emulator, C++ | **no web port found** | HLE BIOS for direct boot; real BIOS/firmware for the menu | auto-detected type | threaded 3D | active (2026-08) | GPL-3.0 | promising for speed; porting needs a frontend + thread handling — not attempted this milestone |
| [melonDS DS](https://github.com/JesseTG/melonds-ds) | modern libretro remake of melonDS | no Emscripten target; CMake fetches many deps | as melonDS | as melonDS | as melonDS | active | GPL-3.0 | not attempted; our libretro shim could host it later |
| soyangelromero/melonds-wasm, fmangela/pkmanager | small 2026 projects embedding a melonDS wasm build | prebuilt | – | – | – | 1–4 stars | GPL-3.0 | unvetted; not used |

**DraStic** (closed source, Exophase). Only publicly described techniques: an
ARM dynamic recompiler (ARM→host JIT), a heavily optimised software 3D
renderer using NEON with optional 2× internal resolution, running parts of
rendering on a second CPU core, and aggressive frame-skip/timing shortcuts. Its
author also released an open replacement BIOS (BSD-2) — that is the FreeBIOS
melonDS ships, and what lets us boot games with no user BIOS. Applicability to
WebAssembly: (1) a JIT would have to emit WebAssembly modules for hot ARM
blocks at run time (`WebAssembly.compile` per block, as v86 does for x86) — a
large project, no DS core does it today, but it is the only path to DraStic-like
CPU savings; (2) rendering on another core maps to wasm threads, which require
cross-origin isolation (COOP/COEP); melonDS already has a threaded soft
renderer to use there; (3) NEON rasterisation maps to wasm SIMD128, but the
cores are not written for it — compiler auto-vectorisation (our SIMD build)
gains only a few percent; (4) frame-skip is already in our runner (it skips
drawing, not emulating, when behind).

## Choice: melonDS (upstream) as the baseline core

**Speed.** DeSmuME is the faster core in every measurement here: +11 % on
stress-3d, +21 % on the 3D commercial title, +17–42 % on 2D, and under the
4× main-thread throttle it still holds the 2D fixture at full speed where
melonDS does not. melonDS still runs everything we tried at **1.48× (worst
synthetic 3D) to 5.6×** hardware speed on this desktop, with no underruns,
inside the full 3D console, from a worker. Neither core keeps up with the
synthetic 3D stress at 4× throttle, so the difference matters at the margin,
not for "works / doesn't work" on desktop. We have **no phone measurements**.

**Why melonDS anyway.**
- *Upstream and maintenance*: melonDS is very actively developed (weekly
  commits) with a clean core/frontend split (`NDSArgs`, `Platform.h`); our
  frontend is ~300 lines against the unmodified upstream tree and builds
  reproducibly in ~30 s. The fast DeSmuME variants we measured are EmulatorJS
  libretro forks (one a 2015 snapshot) that need a libretro shim, an in-memory
  filesystem and file hashing for saves.
- *No user files*: FreeBIOS + generated firmware + direct boot; real
  BIOS/firmware optional (DeSmuME's HLE BIOS also needs none).
- *Saves*: exact save type from melonDS's ROM database and a write callback
  with offsets; DeSmuME infers the type from the SPI command stream (our first
  fixture build hung DeSmuME until we changed how the ROM drives the bus — the
  kind of heuristic that can bite real games).
- *Accuracy*: melonDS is widely regarded as the more accurate DS emulator,
  especially 3D and timing. **Not measured by us** beyond: all five cores pass
  our fixtures, and both families reached the same scenes in both commercial
  titles.
- *Licence*: GPL-3.0-or-later (DeSmuME GPL-2.0-or-later); either requires the
  same source-offer practice; see below.
- *Future headroom*: melonDS's threaded soft renderer is the obvious first
  win once cross-origin isolation is acceptable; idle-loop cost (visible in
  the 2D numbers) and the duplicated ROM buffer are concrete profiling
  targets.

**Decision gate (Milestone 4).** Run this harness on real mid-range Android
and iOS devices (`DEVICE_CHECKLIST.md`). If melonDS misses 60 fps where
DeSmuME holds it on representative games, switch the default: every core here
speaks the same `pc_*` ABI and `EmulatorCore`, so a DeSmuME build is a
registry entry plus licence files, not a rewrite.


## Fixtures (our own test ROMs)

`tests/fixtures/roms/` (zlib): `dual-screen-input` (test patterns on both
screens, frame counter, button/touch echo, 440 Hz tone, EEPROM save counter)
and `stress-3d` (~1900 lit textured quads near the DS's 2048-polygon limit,
fog, edge marking, AA, translucent full-screen quads, a scrolling BG and 192
sprites). Built reproducibly with BlocksDS v1.25.0 in Docker; committed (≈100 KB
each) with `SHA256SUMS`; never in `client/dist` (`scripts/check-dist.mjs`,
enforced by a Vite build plugin). Layout: [LAYOUT.md](../tests/fixtures/roms/LAYOUT.md).

## Harness

`scripts/emu-bench/run.mjs` starts its own Vite dev server, opens headless
Chromium (SwiftShader and/or Metal), and for each core × workload ×
configuration runs the **same in-page procedure** (`client/src/emu/lab/bench.ts`):

1. boot (records WASM init and ROM load time), 2 s warm-up at hardware speed;
2. *dual-screen-input only:* frame counter advancing; button/touch echo check;
3. **unthrottled** for N s (emulated frames per wall second vs 59.8261 Hz);
4. **throttled** (paced at 59.8261 Hz) for N s: per-frame core time
   p50/p95/p99, frame presentation gaps on the main thread, AudioWorklet
   underruns (render quanta that found the buffer empty), main-thread event-loop
   lag (lateness of a 10 ms timer), long tasks (`PerformanceObserver`), rAF
   intervals;
5. *dual-screen-input only:* input→display latency, 20 trials: press B at a
   random time and wait for the echo cell to turn green in a frame delivered to
   the main thread, then the next `requestAnimationFrame` (≈ paint);
6. *standalone dual-screen-input only:* save round trip — press A three times,
   read the save, boot a **fresh core** with it, and check the ROM reports the
   counter at boot;
7. memory: `performance.measureUserAgentSpecificMemory` needs cross-origin
   isolation, which we don't have, so we report the WASM heap size and
   Chrome's main-thread JS heap (the worker's JS heap is not included).

Configurations: `standalone` (the lab page), `flat` (the real app, flat view),
`scene` (the real app, full 3D console with three charms and a strap, DPR 1),
`scene-dpr2`, `main-thread` / `scene-main-thread` (core on the main thread
instead of a worker), `cpu4x` / `scene-cpu4x` (CDP `Emulation.setCPUThrottlingRate`
4×; CDP throttles only the page's main thread, **not workers**, so these run
the core on the main thread; `*-worker` variants show the worker escaping the
throttle), `hires` (DeSmuME 2× internal resolution, downsampled for display).

```bash
tests/fixtures/roms/build.sh                  # fixtures (Docker, BlocksDS)
scripts/cores/melonds/build.sh                # shipped core → client/public/cores/melonds
scripts/cores/libretro/build.sh               # bench-only cores → scripts/emu-bench/.cores (gitignored)
node scripts/emu-bench/run.mjs --gpu both --configs standalone --seconds 6
node scripts/emu-bench/report.mjs docs/benchmarks/emulators/*.json   # Markdown tables
```

**Representative games (local only).** `--representative` also runs two of the
owner's legally owned commercial games, read directly from `EMU_GAMES_DIR` + `EMU_GAME_A`/`EMU_GAME_B`
(env only, no defaults in the repo) and streamed to the headless browser
from a loopback server that knows only those files under random tokens — no copy,
no served directory, nothing committed. Input script: tap A / START / SELECT
once a second for 5 400 frames (emulated unthrottled) to get into gameplay,
then measure. Results name them only as "Commercial title A — 3D action" and
"Commercial title B — 2D adventure"; screenshots and the label→file mapping go
to the gitignored `scripts/emu-bench/.local/`. melonDS and DeSmuME 2015 reached the same scenes (A: a 3D battle; B: a 2D
dialogue scene), checked from those screenshots.

## Dev lab

`npm run dev`, then <http://localhost:5173/emu-lab.html> (dev server only; not
a production build input). Pick a core and worker/main mode, load a ROM with
the file picker (or the two fixture buttons), optionally BIOS/firmware; arrows
= D-pad, X/Z/S/A = A/B/X/Y, Q/W = L/R, Enter = Start, Right Shift = Select;
click/touch the bottom screen; audio plays through an AudioWorklet. In the real
app (dev only), `window.__dualscreenEmu.boot(coreId, romBytes)` runs a ROM on the
console's own screens through `GameHost`.

## Code

| Path | |
| --- | --- |
| `client/src/emu/types.ts` | `EmulatorCore` contract (extended compatibly: optional `setSpeed`, `flushSave`, `setVolume`, `setLid`; `FrameStats.droppedFrames`) |
| `client/src/emu/abi.ts` | wrapper for the `pc_*` C ABI shared by all our builds |
| `client/src/emu/runner.ts`, `pacer.ts` | real-time pacing (59.8261 Hz, catch-up ≤ 3 frames, then drop), frame/audio hand-off, stats |
| `client/src/emu/worker.ts`, `protocol.ts` | Web Worker host; frames transferred from a 3-buffer pool; audio posted straight to the AudioWorklet |
| `client/src/emu/WasmCore.ts` | `EmulatorCore` implementation (worker or main thread) |
| `client/src/emu/audio.ts` | AudioWorklet ring buffer with ±0.5 % rate control and underrun counters |
| `client/src/emu/melonds/` | baseline core factory (SIMD build when supported) |
| `client/src/emu/GameHost.ts` | EmulatorCore ↔ OS screens (`putImageData`) and `Button`/touch names |
| `client/src/emu/registry.ts` | core ids (benchmark-only cores refuse to load in production) |
| `client/src/emu/dev.ts`, `lab/` | dev-only app hook, lab page and in-page benchmark procedures |
| `scripts/cores/melonds/` | Dockerfile + C++ frontend for the shipped core |
| `scripts/cores/libretro/` | Dockerfile + minimal libretro frontend for the benchmark-only cores |
| `scripts/emu-bench/` | harness and report generator |
| `client/public/cores/melonds/` | shipped core: `.mjs` + `.wasm` (+SIMD), `COPYING`, `THIRD-PARTY-NOTICES.txt`, `SOURCE.md` |

Assets load lazily: nothing under `client/src/emu` is imported by the app
outside the dev-only hook, so DualScreen Space users download no emulator code; the
core's `.mjs`/`.wasm` (1.3 MB; 414 KB gzip, 316 KB brotli — the build now precompresses them and the server sends `application/wasm`) are fetched only by
`init()`. No cross-origin isolation headers were added: the build is
single-threaded and does not need them.

## Licence obligations

- melonDS is GPL-3.0-or-later; shipping `client/public/cores/melonds` makes
  the DualScreen Space deployment a distributor of a GPL-3 binary. `COPYING`,
  `THIRD-PARTY-NOTICES.txt` and `SOURCE.md` (exact upstream commit, our frontend,
  Dockerfile, reproducible hashes, written offer) ship next to it. The
  [application source](https://github.com/danielbuva/dualscreen-space) is also licensed
  under [GPL-3.0-or-later](../LICENSE).
- Benchmark-only cores (DeSmuME GPL-2.0, melonDS-libretro GPL-3.0) are never
  shipped; their build scripts pin exact commits.
- Fixtures: zlib; they statically link BlocksDS libnds/crt0/ARM7 core (zlib,
  MIT, CC0).
