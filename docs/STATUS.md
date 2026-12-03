# Release and vision status

Audited on 2026-12-03 on `revive/vertical-slice`. [PR #1](https://github.com/danielbuva/PictoChat/pull/1) is open. The audited tree has no production deployment evidence.

**Done** means the listed function exists with evidence at the stated scope. **Partial** means some of the requirement exists. **Planned** means implementation remains. **Blocked** names an external prerequisite. **Unverified** means a claim needs evidence. Source and tests show implementation and coverage. CI runs and benchmark reports show execution and results. Browser automation, desktop GPU runs and throttled profiles are simulations for phone performance.

## First-priority work

| Item | Status | Evidence and remaining work |
| --- | --- | --- |
| Verify and land pending iPhone fixes | Partial | Commit [25ef9f0](https://github.com/danielbuva/PictoChat/commit/25ef9f0) adds touch panning prevention and stalled-handshake recovery. The local branch passed 391 unit tests, typecheck, a production build, 75 browser tests with three existing WebKit skips, and 66 download budgets. Physical iPhone Safari evidence remains pending. [Network regressions](../tests/e2e/network.spec.ts), [touch timing](../tests/unit/touch-timing.test.ts), [loopback benchmark](PERFORMANCE.md#touch-and-reconnect-checkpoint-2026-12-03), [device checks](DEVICE_CHECKLIST.md). |
| 1. Preload the default 3D model without saved settings | Done | ffe3533 starts the DS Lite preload before the app entry when settings are absent, handles saved 3D, and skips early 3D downloads for flat. Focused Chromium and desktop WebKit cases passed. [Vite preload](../client/vite.config.ts), [browser coverage](../tests/e2e/startup-preload.spec.ts). |
| 2. Shrink preview bodies to about 60 KB Brotli each | Done | f628566 reduced the four preview bodies to 45.8–63.5 kB Brotli. The final geometry bytes matched for all four, as did the four fixed-camera front renders. A held swap preserved the room, lid, and LCD textures in both test engines. [Build](../client/build/modelGeometry.ts), [sizes and renders](PERFORMANCE.md#lightweight-body-previews), [swap coverage](../tests/e2e/model-screens.spec.ts). |
| 3. Skip matching poster writes and replace Safari WebP WASM fallback with JPEG | Done | 7ba70a6 skips encoding for the stored layout key, keeps older WebP entries readable, uses native JPEG when native WebP encoding is unavailable, and removes the fallback wasm and worker. Both desktop test engines verified real JPEG bytes and zero re-encodes on return. [Poster cache](../client/src/hardware/startupPoster.ts), [poster coverage](../tests/e2e/startup-poster.spec.ts). |
| 4. Remove returning-visit FCP regression at 4× CPU | Done | e58d1f6 defers cached scene evaluation and keeps poster lookup independent. Paired throttled desktop Chromium medians improved from 272/256/216 ms to 204/200/200 ms at 300/25/10 Mbps. [Paired evidence](PERFORMANCE.md#paint-scheduling-on-cached-returns). |
| 5. Keep the previous model mounted when memory allows and measure cost | Done | 58536eb parks one final assembly when memory information and model cost permit it. All six measured revisits rendered on the next animation frame. At 4× CPU the median was 15.5 ms, with 0.32 MiB extra JS heap and 12 KiB of tracked geometry buffers. Phone behaviour remains pending. [Method and results](PERFORMANCE.md#retained-console-models), [policy tests](../tests/unit/hardware/modelRetention.test.ts). |
| 6. Versioned offline app shell, selected 3D assets and update path | Done | df8432c adds the versioned shell and explicit update notice. b9d24f9 warms the complete asset group when the displayed model changes. Both desktop engines verified offline flat and 3D reloads, including after a model switch, and verified release consistency with open tabs. Physical installation checks remain. [Offline tests](../tests/e2e/offline.spec.ts), [device checks](DEVICE_CHECKLIST.md). |
| 7. Hashed inline preload CSP and security headers | Partial | 4538cb3 adds a hash for the served preload, security headers, and CSP-compatible emulator imports and audio. Targeted Chromium and desktop WebKit verified the preload, chat, and emulator. Hosted header and origin checks remain. [Headers](../server/src/securityHeaders.ts), [server coverage](../tests/unit/static-encoding.test.ts). |
| 8. Losslessly shrink final meshes with identical High output | Done | 6266a54 reduces Brotli bytes by 17.9–33.7% across four models. Canonical reserialization matched all four previous final assets, and their frozen-camera front PNGs matched pixel for pixel. Baked and procedural worker equality checks passed in Chromium and desktop WebKit. [Asset equivalence](PERFORMANCE.md#lossless-compression-of-the-high-models), [format tests](../tests/unit/geometry-asset.test.ts). |

## v1.0 checklist

The gaps remain open unless a row records an explicit deferral. Phone runs remain pending in the [physical-device checklist](DEVICE_CHECKLIST.md).

### Virtual hardware

| Requirement | Status | Evidence and remaining work |
| --- | --- | --- |
| Accurate original DS, DS Lite, DSi and DSi XL | Done | All four assembled High models meet the published closed-shell dimensions within ±1.0 mm, and all eight active LCDs meet ±0.5 mm. 3a44a86 corrects the original DS depth, Lite volume placement and DSi envelope. The source-based control and port audit, fixed-camera comparisons, and Chromium checks of the Lite volume and touch coordinates are recorded. Exact physical control centres are unverified. [Hardware measurements and sources](HARDWARE.md). |
| Model-specific materials and physical timing, interaction sounds and haptics | Partial | Materials and lid, button, slider and stylus motion exist. Timing and hardware sound fidelity lack a per-model check, and browser haptics remain. [Materials](../client/src/hardware/models/modelMaterials.ts), [Stage](../client/src/hardware/Stage.tsx), [synthesized sounds](../client/src/os/sound.ts). |
| Hinge detents per model | Partial | 4ee5dbc uses Nintendo's documented DSi 155° stop and DSi XL 120°/155° stops for drag release. The original DS and Lite stops and all physical travel limits remain pending measurement. [Hinge evidence](HARDWARE.md#hinge-stops-and-travel), [release tests](../tests/unit/hardware/lidStops.test.ts). |
| Physical controls, cartridge slots and accessible alternatives | Partial | Play controls, lid, power, stylus and DS cartridge geometry exist. Flat View provides keyboard and touch controls for both shoulders, lid, power, brightness and volume. GBA play remains. The local Chromium suite covers 3D card seating and replacing a seated card after [1adb2ec](https://github.com/danielbuva/PictoChat/commit/1adb2ec). [Flat controls](../client/src/ui/FlatView.tsx), [physical card shelf](../client/src/hardware/cartridge/CartridgeShelf.tsx), [keyboard and gamepad](../client/src/input/keyboard.ts). |
| Shells, stickers, straps and charms | Done | Per-model factory and custom colours, draggable and keyboard-positioned stickers, rotation, scale and layer order save with the console. Straps and charms use the hanging-accessory physics solver. [Design editor](../client/src/hardware/accessories/ShellEditor.tsx), [editor and closed lid sample](media/shell-design.webp), [mobile viewport tests](../tests/e2e/shell-design.spec.ts), [physics tests](../client/src/hardware/accessories/physics.test.ts). |
| Persistent personalization with multiple configurations, import/export and optional sync | Partial | Named local configurations support save, load, rename, delete and versioned JSON import/export from Accessories. Optional account sync remains planned. [Local format](../client/src/configurations/format.ts), [two-browser coverage](../tests/e2e/console-configurations.spec.ts). |

### Communication

| Requirement | Status | Evidence and remaining work |
| --- | --- | --- |
| PictoChat parity with documented deviations | Partial | The matrix documents current behaviour and the internet replacement for local radio. Several shortcuts, sounds and details are approximate or unverified. Confirm them or record the deviation. New surfaces use original UI, glyphs and sounds. [Parity matrix](PARITY.md), [sound coverage](../tests/e2e/sounds.spec.ts). |
| Ordered, deduplicated multiplayer with presence, graceful reconnect, p95 and multi-room load evidence | Partial | The relay has sequence ordering, resume, deduplication and presence. Desktop loopback on `d621fc4` measured p95 1.90 ms browser delivery and 1.14 ms fanout with 200 clients across 52 rooms. Internet latency and load through the deployed edge remain open. [Networking](NETWORKING.md), [benchmark](PERFORMANCE.md#public-relay-integration-checkpoint), [network e2e](../tests/e2e/network.spec.ts). |
| Link, QR and room code invitations, direct room opening, account-free joining | Done | 2a8de87 adds room-specific links, local QR generation, typed codes and direct entry after the recipient accepts. Chromium and desktop WebKit exercised private joining, cancellation, reconnect, full rooms and old session links. Both displayed QR samples decoded to the exact room URL. [Invitations](NETWORKING.md#private-invitations), [browser tests](../tests/e2e/invitations.spec.ts). |
| Local scrapbook with PNG save, view and export | Done | a39a04d adds an on-demand scrapbook for drafts and selected messages. The PNG bytes stay in IndexedDB. Both desktop engines verified exact pixels, persistence, offline export, and deletion. [Scrapbook coverage](../tests/e2e/scrapbook.spec.ts). |
| Opt-in public rooms, safety notice, content policy, rate limits, report, block, mute, automatic hiding and Convex moderation | Partial | The separate public relay and Convex verify holds after independent reports and live removal in the local backend smoke. Chromium and desktop WebKit each passed two browser cases against a local production relay and anonymous Convex deployment, covering consent, private isolation, pointer drawing, report acknowledgement, mute, block and live snapshots. Production defaults to private sessions. Age policy, operator access, hosted abuse tests and monitoring remain open. [Public moderation](../convex/README.md), [browser cases](../tests/e2e/public-rooms.spec.ts), [owner actions](OWNER_ACTIONS.md#hosting-and-public-moderation). |
| Persistent, reversible per-person mute and block across rooms | Partial | Convex stores reversible, cross-room preferences for public guests. The public browser panel applies mute and block through the separate relay, and both desktop engines verified the resulting delivery and replay filtering. Hosted verification remains open. Private sessions retain tab-local seat mute. [Public preferences](../convex/README.md#relay-interface), [browser cases](../tests/e2e/public-rooms.spec.ts). |

### Gaming

| Requirement | Status | Evidence and remaining work |
| --- | --- | --- |
| Optimized swappable melonDS integration and measured speed | Partial | Production uses the worker core and shared interface. Historical headless desktop data shows full-speed playback of tested workloads. Current release-budget runs, phone sustained speed and broad compatibility remain pending. [Core interface](../client/src/emu/types.ts), [benchmarks and limitations](EMULATORS.md), [game e2e](../tests/e2e/game.spec.ts). |
| Local cartridge library | Done | DS imports, card names, local storage, duplicate-file deduplication and persistence are covered on the accessible path. 3D seating reliability is tracked separately. [Browser backend](../client/src/library/browser.ts), [library coverage](../tests/e2e/library.spec.ts), [unit coverage](../tests/unit/library/library.test.ts). |
| Automatic crash-safe saves with versioned backups and import/export | Partial | Strict IndexedDB transactions track current and previous saves and support import/export. Coverage includes persistence across refresh, storage quota recovery and a core crash. Verify abrupt tab termination and concurrent writes on release browsers and portable conversion when a second core lands. [Library writes](../client/src/library/index.ts), [game lifecycle coverage](../tests/e2e/game.spec.ts), [save UI](../client/src/ui/Games.tsx). |
| Controller, keyboard and touchscreen support with remapping | Done | 2b54e47 adds persistent keyboard and standard gamepad button bindings through Games → Controls, with swaps, reset and held-input release. Chromium and desktop WebKit covered the remapped controls in a homebrew game. Gamepad tests are simulations and real controller checks remain. [Bindings](../client/src/input/bindings.ts), [game tests](../tests/e2e/game.spec.ts), [device checks](DEVICE_CHECKLIST.md). |
| Offline gameplay | Done | After a compatible core has been downloaded once, the shell, local card library, and cached core can start a game offline. Chromium and desktop WebKit launched the local homebrew fixture offline and persisted a save. [Game coverage](../tests/e2e/game.spec.ts), [device checks](DEVICE_CHECKLIST.md). |
| Graceful handling of bad game files | Done | Header checks reject malformed imports. Missing file data and a crashed core show recoverable errors in the tested paths. [Import validation](../client/src/library/nds.ts), [library coverage](../tests/e2e/library.spec.ts), [game coverage](../tests/e2e/game.spec.ts). |
| Optional RetroAchievements token login and compliant unlocks | Blocked | In a local Chromium probe, a cross-origin request to the official emulator endpoint with a synthetic all-zero identifier was unreadable. The endpoint returned no CORS allowance on the tested local GET and placeholder-origin preflight. This checks unauthenticated transport only. Confirm a supported browser origin and client identity before implementing direct softcore login and unlocks. Hardcore is deferred beyond v1.0 pending six months of public availability and approval. [Emulator endpoint](https://github.com/RetroAchievements/rcheevos/blob/master/src/rapi/rc_api_common.c), [approval criteria](https://docs.retroachievements.org/general/hardcore-compliance-requirements.html#d-eligibility-timeline), [owner actions](OWNER_ACTIONS.md#retroachievements). |

### Experience

| Requirement | Status | Evidence and remaining work |
| --- | --- | --- |
| Minimal default, optional lazy desk and bedroom, time-of-day lighting | Partial | A minimal tabletop and surrounding appearance settings exist. Desk/bedroom scenes and adjustable scene lighting remain. [Stage](../client/src/hardware/Stage.tsx), [appearance controls](../client/src/ui/Hud.tsx). |
| Photography with interface hiding, free camera, lighting, resolution, local save and system sharing | Done | Accessories → Photograph console opens a free camera with three lighting presets, six PNG sizes, hidden controls and local save. Compatible browsers can share the captured file through the system sheet. Physical phone checks remain. [Photo studio](../client/src/photography/PhotoPanel.tsx), [browser tests](../tests/e2e/photography.spec.ts), [device checklist](DEVICE_CHECKLIST.md). |
| Mobile and desktop usability | Partial | Book framing and pointer mapping have automated coverage. Controller navigation of the surrounding interface, touch target/safe-area review and physical-device results remain. [Orientation coverage](../tests/e2e/orientation.spec.ts), [device checks](DEVICE_CHECKLIST.md). |
| Accessible flat mode, keyboard, reduced motion and WCAG 2.2 AA | Partial | Flat View has named screens and controls, keyboard holds, focus restoration and a system dialog usable on a first offline open. Chromium and desktop WebKit verified keyboard, system sliders, touch, book layout and invite wake. Firmware canvas content, real assistive technology, reduced motion and WCAG audits remain. [Flat controls](../tests/e2e/flat-accessibility.spec.ts), [device checks](DEVICE_CHECKLIST.md). |
| Startup and interaction budgets | Partial | Brotli and gzip budgets hold for the flat and 3D paths, model assets and lazy features. 296ca75 adds paired CI limits for startup and switch timing, heap and geometry allocation, idle/drawing/gameplay frame time, and emulator speed. The functional smoke exercised all 15 runtime metrics. The local six-pair comparison at `eeb9552` put 14 metrics within 5%. Warm final-model time was 7.22% above its paired reference, with four of six pairs over the limit. Confirmation samples and the hosted result remain open. [Download budgets](PERFORMANCE.md#production-download-budgets), [runtime workflow](../.github/workflows/runtime-performance.yml). |
| Graphics settings and persistent Auto/High/Medium/Low presets | Done | The Graphics panel applies persistent presets. Low uses the small bodies without downloading the final meshes. Both desktop engines verified preset changes and Low offline reload. High matched eight fixed-camera views pixel for pixel. [Desktop results](PERFORMANCE.md#graphics-presets), [browser tests](../tests/e2e/graphics.spec.ts). |
| Graphics model detail, cached/contact/no shadows, resolution cap, reflection quality, anisotropy, antialias, frame cap and physics quality | Done | The Advanced panel exposes each setting. Antialiasing takes effect on the next entry to 3D because it belongs to the WebGL context. Three throttled desktop runs per preset measured actual draw rate and heap. Device runs remain pending. [Advanced controls](../client/src/ui/GraphicsSettings.tsx), [preset results](PERFORMANCE.md#throttled-desktop-comparison-2026-12-03), [device checks](DEVICE_CHECKLIST.md). |
| Graphics Auto GPU tier, device memory, save-data and frame-time hysteresis | Done | Auto uses reported device memory and data saver, classifies supported GPUs from same-origin data, and adjusts after sustained frame-time changes. A manual preset or Advanced override persists. [Policy](../client/src/graphics/policy.ts), [policy tests](../tests/unit/graphics-policy.test.ts). |
| Feedback and bug report form | Partial | The on-demand form accepts a category and description, displays the public-issue notice, and previews optional diagnostics from a fixed allowlist. The relay and Convex action enforce input validation, rate limits and deduplication. Local tests use mocked GitHub submissions. Screenshot attachments are deferred while the current screen or console can contain messages or game data. Hosted secrets and live submission remain open. [Feedback](FEEDBACK.md), [owner actions](OWNER_ACTIONS.md#github-issue-submission). |
| Versioned local storage, persistence request, usage, backup/restore and data deletion | Partial | Profile storage has migration logic. The library uses a versioned database, exposes usage, and requests persistent storage. Full backup/restore, later database migrations and delete-all across local and shared state remain. [Profile storage](../client/src/store/profile.ts), [library storage](../client/src/library/browser.ts), [Games UI](../client/src/ui/Games.tsx). |
| Installable PWA with compatible offline behaviour | Partial | Manifest, icons, same-release caches, offline navigation, and update notice are implemented. Desktop browser automation passed, and physical installation and update checks remain pending. [Manifest](../client/public/app.webmanifest), [offline tests](../tests/e2e/offline.spec.ts), [device checks](DEVICE_CHECKLIST.md). |
| Privacy policy, terms, licences, attribution, source offer and disclaimer | Partial | dd7224b adds the GPL licence, public attribution, source offer and footer. 7a53bf3 links privacy and community terms reflecting the current private relay, with navigation verified in Chromium and desktop WebKit. Production contact and log-retention details remain. [Privacy](../client/public/legal/privacy.html), [terms](../client/public/legal/terms.html), [owner actions](OWNER_ACTIONS.md#hosting-and-public-moderation). |
| Account-free onboarding into chat within seconds | Partial | Chromium and desktop WebKit with empty storage exercised the real power control, first-boot setup, room entry and a server-echoed drawing using Flat View. One local run per engine reached the echo in 8.34 and 5.52 seconds respectively. A fresh private invitation has a direct route with explicit acceptance. Phone timings and ease of first use remain unverified. [First visit timings](PERFORMANCE.md#first-visit-through-flat-view), [invitation coverage](../tests/e2e/invitations.spec.ts), [device checks](DEVICE_CHECKLIST.md). |

### Infrastructure and gates

| Requirement | Status | Evidence and remaining work |
| --- | --- | --- |
| Persistent Convex state within current free-tier limits | Partial | Gated moderation, guest preferences and feedback are implemented. The feedback action has mocked submission tests. Hosted usage and shared invitation and configuration persistence remain open. [Backend limits and retention](../convex/README.md), [owner actions](OWNER_ACTIONS.md#convex-deployment). |
| Compare Convex reactive queries versus relay and publish decision | Done | f3fdbd0 compares both transports with synthetic ink on loopback. At 200 clients over 50 rooms, peer p95 was 0.563 ms for the relay and 13.169 ms for Convex. Both passed ordering, deduplication and reconnect replay. Retain the live relay and use Convex for durable state. Hosted latency remains unverified. [Measurements and quotas](TRANSPORT_PROBE.md), [decision](ARCHITECTURE.md#realtime-transport-decision). |
| Serve precompressed immutable assets over HTTPS with supported headers and rollback | Partial | e64989c adds a release smoke for compression, cache headers, the literal CSP hash, offline asset integrity, and a synthetic relay exchange. Local TLS proxy testing negotiated HTTP/2 and WSS, and a two-build rollback restored the exact previous cached release. The local Docker daemon was unavailable for an image run. Public edge and hosted rollback still need verification. [Deployment runbook](DEPLOYMENT.md), [checker](../scripts/check-release.mjs). |
| Repository and shipped GPL terms | Done | [dd7224b](https://github.com/danielbuva/PictoChat/commit/dd7224b) added the full repository licence, all workspace metadata, a licences page and source links. The core licence and notices ship beside the core. [Repository licence](../LICENSE), [licences](LICENSES.md), [core source offer](../client/public/cores/melonds/SOURCE.md). |
| Cross-browser e2e, visual checks and budgets on release candidate | Partial | The local `e098ea1` Node 22 build passed typecheck, 457 unit tests, 144 Chromium and desktop WebKit tests, and 78 download groups. The four gated public tests passed separately against anonymous Convex with 79 download groups. All eight High renders matched the previous build, and startup framing matched at the three stock viewport sizes in both engines. GitHub Actions passed all 122 browser tests on the earlier `24953f5` build. Hosted verification of the current candidate and runtime calibration remain open. [Successful hosted CI](https://github.com/danielbuva/PictoChat/actions/runs/47228636865), [runtime CI](https://github.com/danielbuva/PictoChat/actions/runs/47228636879), [visual method](PERFORMANCE.md#graphics-presets). |
| Security review of headers, CSP, rate limits, origins, dependencies and abuse | Partial | 4538cb3 adds CSP and release headers. d003c6a makes browser WebSocket upgrades same-origin by default and tests the policy. The local dependency audit returned no findings. Hosted origin, proxy and header checks, and public-safety tests remain. [Server](../server/src/main.ts), [limits](NETWORKING.md#limits-and-abuse-protection), [origin tests](../tests/unit/origin.test.ts), [hub tests](../tests/unit/hub.test.ts). |
| Complete checklist items or explicitly defer them with reason | Partial | The matrix records open work and the hardcore deferral. Hardware and phone measurements remain listed for verification. Planned items remain open. |
| Preview, merge PR #1, deploy from main, verify health, rollback and Convex recovery | Planned | No deployment is recorded in [GitHub Deployments](https://github.com/danielbuva/PictoChat/deployments). The release checks precede merge and production deployment. Hosting access and scoped credentials are in [owner actions](OWNER_ACTIONS.md). |
| Physical phone checklist documented | Done | The [device checklist](DEVICE_CHECKLIST.md) lists physical iPhone Safari/Android Chrome and integrated desktop checks. Device execution and recorded results remain unverified. |

## Product vision

This inventory follows the sections in [VISION.md](VISION.md). The v1.0 checklist above sets release scope. The vision includes work scheduled after release.

### 1. Virtual hardware

| Features | Status | Evidence or dependency |
| --- | --- | --- |
| Original DS, DS Lite, DSi and DSi XL | Done | Four distinct console builders and model selection. [Model loaders](../client/src/hardware/loadModel.ts), [model-switch coverage](../tests/e2e/model-screens.spec.ts). |
| Faithful proportions and appearance, model plastics and physical characteristics | Partial | The four High bodies and eight active LCDs meet documented tolerances, with matched-camera comparisons for corrected geometry. Model-specific surface properties and physical interaction timing still need broader physical comparison. [Hardware measurements](HARDWARE.md), [materials](../client/src/hardware/models/modelMaterials.ts). |
| Interactive hinges/lids and tactile animated buttons | Done | Lid drag, spring motion and button travel are built. [Stage](../client/src/hardware/Stage.tsx), [shared model](../client/src/hardware/models/Handheld.tsx). |
| Functional physical buttons, D-pad and shoulders, removable and interactive stylus | Done | Mesh input and stylus controls exist. Accessible alternatives are tracked in the v1 hardware checklist. [Shared model](../client/src/hardware/models/Handheld.tsx), [hardware types](../client/src/hardware/types.ts). |
| Power and communication LEDs, volume and brightness | Done | Virtual power/connection drive indicators and settings drive sound and backlight. [Stage](../client/src/hardware/Stage.tsx), [System](../client/src/os/System.ts). |
| Functional cartridge slots | Partial | DS slot is live with geometry and insertion state. Concurrent and replacement insertion passed locally after [1adb2ec](https://github.com/danielbuva/PictoChat/commit/1adb2ec). Hosted and device verification remain. [Cartridge shelf](../client/src/hardware/cartridge/CartridgeShelf.tsx), [insert test](../tests/e2e/library.spec.ts). |
| Game Boy Advance slots on original DS and DS Lite | Partial | Model geometry includes the slot or cover. Interactive GBA cards depend on the separate core. [Original DS](../client/src/hardware/models/OriginalDS.ts), [DS Lite](../client/src/hardware/models/DSLite.tsx), [game core contract](../client/src/emu/types.ts). |
| Microphone and camera on compatible models | Planned | Device permission flow, original camera app and emulator microphone input remain. [Core contract](../client/src/emu/types.ts). |
| Authentic sleep/wake and power on/off | Partial | Lid-driven sleep, wake and power transitions have code and browser tests. Model timing, haptics and real-device interactions need comparison. [System](../client/src/os/System.ts), [game e2e](../tests/e2e/game.spec.ts). |
| Authentic physical interaction sounds and mobile haptics | Partial | Synthesized sounds exist. Model-appropriate hardware feedback and haptics need implementation and device verification. [Sound module](../client/src/os/sound.ts), [device checklist](DEVICE_CHECKLIST.md). |
| Free Inspect camera, dedicated Play angles and smooth transitions | Done | Orbit/pan, model-framed Play and eased camera transitions exist. [Stage](../client/src/hardware/Stage.tsx), [play poses](../client/src/hardware/playPose.ts), [orientation coverage](../tests/e2e/orientation.spec.ts). |

### 2. System software

| Features | Status | Evidence or dependency |
| --- | --- | --- |
| Model-specific system menus, startup sequences and original menu animations/typography/sounds/transitions | Partial | DS and DSi family styles and original boot art exist. See verified and approximate behaviours in [parity](PARITY.md). [Boot](../client/src/os/apps/BootApp.ts), [DS menu](../client/src/os/apps/MenuApp.ts), [DSi menu](../client/src/os/apps/DSiMenuApp.ts), [firmware-switch coverage](../tests/e2e/model-screens.spec.ts). |
| Clock/calendar, user profiles, nicknames/personal messages, birthday, favourite colours and date/time | Done | These settings persist and appear in the appropriate menu or chat view. [Settings app](../client/src/os/apps/SettingsApp.ts), [profile store](../client/src/store/profile.ts), [system tests](../tests/unit/client-console.test.ts). |
| System language settings | Planned | Profile/system settings lack locale data and translated copy. [System preferences](../client/src/store/profile.ts). |
| App launching, cartridge recognition | Done | The OS launches registered apps and recognizes an inserted DS card. [System](../client/src/os/System.ts), [game e2e](../tests/e2e/game.spec.ts). |
| Model-specific system features | Partial | DSi carousel and DS-specific menu behaviour exist. Distinct DSi applications and compatible GBA actions remain. [DSi routing coverage](../tests/unit/os/dsiRouting.test.ts), [DS menu](../client/src/os/apps/MenuApp.ts). |
| Optional user-supplied authentic firmware experience | Planned | The dev lab accepts separate local BIOS/firmware. Safe import and optional firmware boot on the product path remain. [Dev lab](EMULATORS.md#dev-lab). |

### 3. PictoChat

| Features | Status | Evidence or dependency |
| --- | --- | --- |
| Rooms A–D, 16 participants each, counts and presence, join/leave notifications, nicknames and colours | Done | The room logic, rendered roster/banner and capacity tests cover these functions. [Parity](PARITY.md), [network e2e](../tests/e2e/network.spec.ts), [hub tests](../tests/unit/hub.test.ts). |
| Real-time internet communication between users | Partial | Relay works across browser connections with loopback p95/load data. A deployed internet test remains. [Networking](NETWORKING.md), [latency evidence](PERFORMANCE.md#results-after-the-performance-pass-2026-12-01). |
| Handwritten and freehand drawing, drawing tools and eraser, keyboard pages/character sets, typed and handwritten ink together | Done | Pens, eraser, kana and other keyboard pages, drag/drop and unified bitmap compose are implemented. [Parity](PARITY.md), [composer](../client/src/apps/pictochat/composer.ts), [kana tests](../tests/unit/pictochat-kana.test.ts). |
| Copy/modify messages, history interaction, participant-specific navigation and DSi rainbow pen | Done | Copy from log, scroll, tap nickname for profile message and hardware-gated rainbow pen are present. [Parity](PARITY.md), [chat tests](../tests/e2e/chat.spec.ts). |
| Faithful interface dimensions and appearance, authentic interaction sounds | Partial | The original app's interaction conventions inform an independently rendered canvas UI and synthesized sounds. Matrix records unverified or approximate details. [Parity](PARITY.md), [layout tests](../tests/unit/pictochat-layout.test.ts), [sound e2e](../tests/e2e/sounds.spec.ts). |
| Reliable ordered delivery, identical message appearance and graceful reconnect | Done | Canonical sequence, replay cursor and indexed bitmap rendering are verified for local browser traffic. Real-device return-to-app stays in the device checklist. [Networking](NETWORKING.md), [browser coverage](../tests/e2e/chat.spec.ts), [network e2e](../tests/e2e/network.spec.ts). |
| Account-free communication and private sessions | Done | A session link joins a private code space without accounts. [Session](../client/src/apps/pictochat/session.ts), [networking](NETWORKING.md#private-vs-public-sessions). |
| Shareable invitations and room codes | Done | Links and local QR codes target a room. Guests can enter a code or accept the room link. [Invitation coverage](../tests/e2e/invitations.spec.ts). |
| Optional public sessions with safety protections | Partial | The optional public drawing panel and separate relay passed local Chromium and WebKit checks for explicit consent and private-room isolation. Production policy, operator and hosted checks remain. [Public relay](../convex/README.md#relay-interface), [browser cases](../tests/e2e/public-rooms.spec.ts). |
| Block, mute and report | Partial | Per-seat mute and private reports exist. Both desktop engines verified public preferences, report acknowledgements and live visibility through the separate relay. Hosted operator and abuse checks remain. [Safety features](NETWORKING.md#safety-features), [public moderation](../convex/README.md). |

### 4. Game emulation

| Features | Status | Evidence or dependency |
| --- | --- | --- |
| Run user-provided DS files, dual screens, physical buttons, touchscreen and keyboard | Done | End-to-end homebrew runs show local import, dual-screen output and input. [Game coverage](../tests/e2e/game.spec.ts), [core bridge](../client/src/emu/GameHost.ts). |
| Play user-provided GBA files on compatible models | Planned | Evaluate mGBA and compatible licensing after v1. Connect a second core without rewriting library or input paths. [Core interface](../client/src/emu/types.ts). |
| Controller support | Partial | Standard gamepad polling and persistent custom bindings have browser simulation coverage. Physical controller and device compatibility remain unverified. [Polling](../client/src/input/keyboard.ts), [bindings](../client/src/input/bindings.ts), [device checks](DEVICE_CHECKLIST.md). |
| Custom mappings and microphone | Partial | Persistent keyboard and gamepad mappings work in the game path. Permission-aware microphone access remains. [Keyboard/controller mappings](../client/src/input/bindings.ts), [core interface](../client/src/emu/types.ts). |
| Game audio | Done | AudioWorklet and volume integration exist with underrun metrics in tested desktop workloads. Phone audio remains unverified. [Audio](../client/src/emu/audio.ts), [benchmarks](EMULATORS.md#results-headless-desktop-chromium-m2-pro). |
| In-game saves, backups, import/export | Partial | Versioned database, retry and battery save round-trip. Portable multi-core conversion and abrupt termination verification remain. [Library](../client/src/library/index.ts), [save e2e](../tests/e2e/game.spec.ts). |
| Save states and rewind where supported | Planned | No state serialization API is exposed on the product core interface. [Interface](../client/src/emu/types.ts). |
| Suspend/resume and lid behaviour | Done | Core pause/resume and lid input are wired. Visibility and lid cases are covered with lawful fixtures. [Game app](../client/src/apps/game/GameApp.ts), [lifecycle coverage](../tests/e2e/game.spec.ts). |
| Fast-forward | Partial | Benchmark core speed control exists. A production UI, pacing policy and capability checks remain. [Speed contract](../client/src/emu/types.ts). |
| Fullscreen gameplay | Planned | Browser fullscreen workflow remains. [View controls](../client/src/ui/Hud.tsx). |
| Enlarged and flat-screen modes, configurable screen layouts | Partial | Flat view and left/right book layouts exist. Flexible screen pairing, individual screen scale and fullscreen options remain. [Orientation](../client/src/orientation.ts), [orientation coverage](../tests/e2e/orientation.spec.ts). |
| Offline gameplay | Done | A downloaded core and local game can relaunch offline after reload. Both test engines exercised a lawful fixture and save persistence. [Game coverage](../tests/e2e/game.spec.ts). |
| Graceful incompatible/corrupt file handling | Done | Current routes reject invalid headers and handle missing game and core errors. [Library coverage](../tests/e2e/library.spec.ts), [game coverage](../tests/e2e/game.spec.ts). |
| Game compatibility information and optional user-supplied BIOS/firmware | Partial | Dev lab accepts BIOS/firmware and documented tested workloads exist. User-facing compatibility and import controls remain. [Emulator survey and dev lab](EMULATORS.md). |
| Reproducible emulator selection and equivalent standalone/full-console comparisons for speed, latency, frame pacing, audio, load and memory | Done | Five cores benchmarked on matching workloads with raw headless desktop reports. The documentation distinguishes desktop, software GL and CDP throttle. [Emulator harness](EMULATORS.md#harness), [raw reports](benchmarks/emulators/). |
| Accuracy, ordinary phone performance and post-v1 reevaluation | Unverified | Test ROMs and two representative local workloads cover a narrow accuracy/speed scope. Equivalent phone and post-release runs remain. [Benchmark limitations](EMULATORS.md#choice-melonds-upstream-as-the-baseline-core), [device checklist](DEVICE_CHECKLIST.md). |

### 5. RetroAchievements

| Features | Status | Evidence or dependency |
| --- | --- | --- |
| Play without linking an account | Done | Game host takes local ROM bytes and core configuration only. [Game host](../client/src/emu/GameHost.ts). |
| Optional account connection, recognition of compatible imported games and clear eligibility | Blocked | The current cross-origin probe could not read the emulator endpoint. A supported direct browser token flow and recognized client identity are prerequisites for local game identification and privacy disclosures. [Integration guide](https://github.com/RetroAchievements/rcheevos/wiki/rc_client-integration), [owner actions](OWNER_ACTIONS.md#retroachievements). |
| Tracking, unlock notices, descriptions/requirements, progress/history, mastery, leaderboards, optional in-game notifications and standard mode | Planned | Build from a compliant evaluation client and verify actual acknowledgements before showing unlocks or rankings. [RetroAchievements client guide](https://github.com/RetroAchievements/rcheevos/wiki/rc_client-integration). |
| Hardcore mode and its emulator compliance | Blocked | Third-party approval requires a compliant client and six months of public availability. Deferred beyond v1. [Approval criteria](https://docs.retroachievements.org/general/hardcore-compliance-requirements.html). |

### 6. Physical cartridge collection

| Features | Status | Evidence or dependency |
| --- | --- | --- |
| Local imports, individual virtual cards, editable labels, neutral default designs, persistent collection | Done | Browser library stores card metadata, game blobs and versioned saves. [Cards and labels](../client/src/library/index.ts), [Games UI](../client/src/ui/Games.tsx), [import e2e](../tests/e2e/library.spec.ts). |
| Faithful cartridge shape/dimensions, pick up, rotate, inspect, physically insert/eject, authentic insertion and feedback | Partial | Original model, hand and animation exist. Verify dimensions, tactile feedback and 3D progression on the release candidate. [Card model](../client/src/hardware/cartridge/cardGeometry.ts), [shelf](../client/src/hardware/cartridge/CartridgeShelf.tsx), [slot tests](../tests/unit/hardware/cartridgeSlot.test.ts). |
| User-provided artwork | Partial | Library validation and rendering paths support artwork. Product selection and lifecycle need end-to-end coverage. [Artwork storage](../client/src/library/index.ts), [shelf artwork](../client/src/hardware/cartridge/CartridgeShelf.tsx). |
| Cartridge recognition and easy insert/eject alternative | Done | Games panel supplies accessible controls and OS sees seated card metadata. [Library e2e](../tests/e2e/library.spec.ts), [game e2e](../tests/e2e/game.spec.ts). |
| Rearrangeable collection, organizers, physical cases and customizable packaging | Partial | An automatically laid out shelf/tray exists. Rearranging, other organizers, cases and packaging remain. [Shelf layout](../client/src/hardware/cartridge/CartridgeShelf.tsx). |
| Playtime statistics, last-played and completion tracking | Planned | Need local per-game progress metadata and privacy-preserving UI. [Library types](../client/src/library/types.ts). |

### 7. Console customization

| Features | Status | Evidence or dependency |
| --- | --- | --- |
| Swap generations, authentic-colour approximations, metallic finishes and persistent personalization | Done | Per-model palettes include metallic choices, with state restoration and live model swaps. [Palettes](../client/src/hardware/palettes.ts), [store](../client/src/store/profile.ts), [swap e2e](../tests/e2e/model-screens.spec.ts). |
| Custom shell colours, transparent/translucent shells, custom button colours, custom styluses, faceplates and screen protectors | Partial | Each model supports its factory finishes and an editable RGB shell colour. Transparent mouldings, custom button and stylus colours, faceplates and protectors remain. [Palettes](../client/src/hardware/palettes.ts), [customization controls](../client/src/ui/Hud.tsx). |
| Wrist straps, stickers and multiple simultaneous decorations | Done | Capped accessory selections save and render together. [Catalog](../client/src/hardware/accessories/catalog.ts), [catalog tests](../client/src/hardware/accessories/catalog.test.ts). |
| Decals, rhinestones, user sticker artwork, free placement, rotation/resizing/layering | Partial | The six original stickers can be positioned, rotated, scaled and layered on the outer lid. User artwork, decals and rhinestones remain. [Shell editor](../client/src/hardware/accessories/ShellEditor.tsx), [configuration validation](../client/src/configurations/format.ts), [sticker rendering](../client/src/hardware/accessories/Stickers.tsx). |
| Scratches, scuffs, aged/yellowed plastics, worn buttons and fingerprints | Planned | Optional original wear materials need variants and performance budgets. [Model materials](../client/src/hardware/models/modelMaterials.ts). |
| Multiple saved console configurations | Done | Save up to 32 named configurations per browser, including the active model, shell colour, charms, strap and stickers. Applying one preserves the other models’ remembered shell choices. [Storage](../client/src/configurations/storage.ts), [browser coverage](../tests/e2e/console-configurations.spec.ts). |

### 8. Charms and accessories

| Features | Status | Evidence or dependency |
| --- | --- | --- |
| Interchangeable charms, keychain-like charms, straps, multiple simultaneous charms and persistent accessory choices | Done | Model accessory catalog and migration coverage exist. [Catalog](../client/src/hardware/accessories/catalog.ts), [catalog tests](../client/src/hardware/accessories/catalog.test.ts). |
| Model-appropriate attachment locations, convincing hanging and natural interaction movement | Partial | Attachment coordinates and chain solver exist, with long-run constraint tests. Compare locations against each model and verify phone behaviour. [Accessory scene](../client/src/hardware/accessories/ConsoleAccessories.tsx), [physics tests](../client/src/hardware/accessories/physics.test.ts). |
| User-selectable accessory colours, carrying cases, protective shells, stylus accessories and additional decorative physical accessories | Planned | Expand the original catalog and persist user variants. [Catalog](../client/src/hardware/accessories/catalog.ts). |

### 9. Personal environments

| Features | Status | Evidence or dependency |
| --- | --- | --- |
| Minimal environment, distraction-free gameplay | Partial | A minimal stage and flat mode exist. A dedicated distraction-free presentation remains. [Stage](../client/src/hardware/Stage.tsx), [flat view](../client/src/ui/FlatView.tsx). |
| Desk/tabletop, bedroom, outdoor environments, customizable backgrounds/surfaces, day/night/sunset | Partial | The default has a simple tabletop and light/dark modes. Dedicated scene modules, custom surfaces/backgrounds and time-of-day lighting remain. [Stage](../client/src/hardware/Stage.tsx), [HUD](../client/src/ui/Hud.tsx). |
| Ambient sound, rain, desk objects, stationery, collectibles, cartridge displays, stands, rearrangeable objects and persisted scene configurations | Planned | The existing card shelf sits beside the base. Optional scene assets and local scene state depend on the lazy environment layer. [Shelf](../client/src/hardware/cartridge/CartridgeShelf.tsx), [profile store](../client/src/store/profile.ts). |

### 10. Photography and sharing

| Features | Status | Evidence or dependency |
| --- | --- | --- |
| Free camera positioning and close-up framing | Done | Inspect can orbit, zoom and move around the console. [Stage](../client/src/hardware/Stage.tsx). |
| Photography mode, custom lighting, screenshots, UI hiding, image sharing | Done | Photos contain the original console and accessories with blank displays. Imported cartridge artwork, game pixels and chat stay outside the export. [Scene construction](../client/src/photography/studio.ts), [privacy tests](../tests/unit/photo-scene.test.ts), [PNG and sharing tests](../tests/e2e/photography.spec.ts). |
| Share console configurations, inspect others' consoles, share original art, profiles and showcases | Planned | Depends on a versioned customization format, visibility/access controls and moderation of explicitly shared user content. [Local customization format](../client/src/store/profile.ts), [public-session safeguards](NETWORKING.md#private-vs-public-sessions). |

### 11. Expanded social experiences

| Features | Status | Evidence or dependency |
| --- | --- | --- |
| Friend lists, virtual local wireless discovery, private friend gatherings, persistent private rooms, visiting spaces and inspecting others' consoles | Partial | Ephemeral private sessions exist. Friends, visibility settings, discovery and persistent shared entities depend on the separate Convex social surface. [Session model](NETWORKING.md#model). |
| Local scrapbooks, saved messages, and PNG drawing exports | Done | Drafts and selected messages can be saved explicitly and exported offline. [Scrapbook coverage](../tests/e2e/scrapbook.spec.ts). |
| Handwritten postcards, offline delivery, conversation export, time capsules, and original creative sharing | Planned | Shared delivery needs opt-in controls and moderation. Local full-conversation export remains. [Message bitmap flow](ARCHITECTURE.md#data-flow-sending-a-drawing). |
| Local multiplayer games over internet and functional Download Play where feasible | Partial | The Download Play screen depicts the no-host state. Emulator networking and compatibility with permitted user content are unresolved. [Download Play app](../client/src/os/apps/DownloadPlayApp.ts). |
| Clear privacy and visibility controls | Partial | Current invite sessions and local mute have narrow visibility. Shared-state opt-ins and visibility management remain. [Networking safety](NETWORKING.md#safety-features). |

### 12. Additional virtual applications

| Features | Status | Evidence or dependency |
| --- | --- | --- |
| Flipnote-inspired original interface, frame drawing and original tools, playback, onion skinning, audio, editing, local library, export and friend sharing | Planned | Requires lazy app routing, versioned animation documents and recording/export. Sharing depends on original-content and visibility rules. [App contract](../client/src/os/types.ts). |
| DSi Camera-inspired original interface, device camera, effects, photo editing, albums, local storage and export | Planned | Requires consented camera capture and local, exportable albums. [DSi app menu](../client/src/os/apps/DSiMenuApp.ts). |
| DSi Sound-inspired original interface, local audio import/playback/recording, pitch/speed, effects, original visualizations and local recordings | Planned | Requires consented recording and a private, lazy audio pipeline. [App contract](../client/src/os/types.ts). |

### 13. Modern conveniences

| Features | Status | Evidence or dependency |
| --- | --- | --- |
| Installable experience and compatible offline operation | Partial | Versioned app shell and offline cached gameplay have desktop coverage. Phone installation remains pending. [Offline coverage](../tests/e2e/offline.spec.ts), [device checks](DEVICE_CHECKLIST.md). |
| Automatic local saving and recovery after interruptions | Partial | Core crash, refresh and quota are covered with test ROMs. Whole-app backup and eviction recovery remain. [Game lifecycle e2e](../tests/e2e/game.spec.ts). |
| Export/import console configurations, complete backups, cross-device sync | Partial | Versioned local JSON import/export covers console appearance and accessories. Complete account backups and optional cross-device sync remain planned. [Configuration format](../client/src/configurations/format.ts), [game save import/export](../client/src/ui/Games.tsx). |
| Custom keyboard shortcuts and controller mappings, fullscreen | Partial | Games → Controls exposes persistent keyboard and gamepad mappings. Shell shortcuts and fullscreen actions remain. [Bindings](../client/src/input/bindings.ts), [HUD](../client/src/ui/Hud.tsx). |
| Accessible flat mode, mobile-friendly alternatives, sizes and orientations | Partial | Flat View exposes labelled screens, keyboard and pointer input, and system controls on the first offline launch. Desktop Chromium and WebKit covered narrow touch and book layouts. Physical phone, screen reader and shell controller checks remain. [Flat view](../client/src/ui/FlatView.tsx), [orientation tests](../tests/e2e/orientation.spec.ts). |
| Adjustable brightness and volume | Done | OS/physical controls change backlight and game/UI volume. Phone mute/autoplay are device checks. [System](../client/src/os/System.ts), [game e2e](../tests/e2e/game.spec.ts). |
| Adjustable visual quality and auto adaptation | Done | Auto, High, Medium, Low and Advanced settings apply through the normal UI. [Presets and throttle measurements](PERFORMANCE.md#graphics-presets). |
| Reduced motion options | Partial | Scene and PictoChat read the browser setting. Full reduced-motion validation and app-specific override remain. [Stage](../client/src/hardware/Stage.tsx), [parity](PARITY.md). |
| Storage usage, data portability, account and data deletion | Partial | Storage meter, standard save files and cartridge removal exist. Whole-app portability and delete-all remain. [Games UI](../client/src/ui/Games.tsx), [library](../client/src/library/index.ts). |

### 14. Content ownership and privacy

| Features | Status | Evidence or dependency |
| --- | --- | --- |
| Exclude commercial ROMs, proprietary BIOS/firmware, commercial artwork, extracted assets and unauthorized links | Done | Current shipping asset inventory is original and includes a lawful reimplementation of game boot support. Homebrew fixture exclusions run on the build. Keep those checks when adding features. [Licences](LICENSES.md), [distribution check](../scripts/check-dist.mjs), [core notices](../client/public/cores/melonds/THIRD-PARTY-NOTICES.txt). |
| User-provided files and fully local game content, including absence from analytics, uploads and social traffic | Partial | Local DS imports/saves and no game data in captured traffic for the import test. Retail BIOS, firmware and artwork flows still need product coverage, and future reporting/social paths must preserve the boundary. [Local storage](../client/src/library/browser.ts), [network-capture test](../tests/e2e/library.spec.ts). |
| Privacy for personal information, messages, recordings, photos, saves and original creative work | Partial | Chat is transient with TLS on deployed HTTPS, and saves are held locally. Privacy notice, retention/deletion for future shared state and new creative app policies remain. [Networking](NETWORKING.md), [local backend](../client/src/library/browser.ts). |
| Clear unofficial status, respect for IP and attribution | Partial | Footer, boot and repository docs identify an independent project using original assets. Public licences are in [dd7224b](https://github.com/danielbuva/PictoChat/commit/dd7224b). Terms and install/store metadata need release evidence. [Footer](../client/src/ui/Hud.tsx), [licences](LICENSES.md). |

### 15. Performance and quality

| Features | Status | Evidence or dependency |
| --- | --- | --- |
| Fast initial/repeat load, smooth interaction/frame rate, minimal drawing delay and reliable real-time traffic | Partial | Demand rendering, staged loads and loopback pen/network benchmarks exist. Return FCP, worst-case draw/play timing, network deployment and release budgets remain. [Performance reports](PERFORMANCE.md). |
| Gameplay latency, sustained full speed and stable audio | Partial | Multiple synthetic and representative workloads reach full speed in desktop tests. Input latency and audio underruns are reported for the tested browser/configuration. Phone limits remain unverified. [Emulator reports](EMULATORS.md). |
| Memory and battery, efficient background work | Partial | Visibility pauses the game. JS and WASM heaps have benchmark samples. GPU estimates, background budget and physical battery/thermal data remain. [Visibility coverage](../tests/e2e/game.spec.ts), [emulator memory and limits](EMULATORS.md#results-headless-desktop-chromium-m2-pro), [device checks](DEVICE_CHECKLIST.md). |
| Ordinary hardware, desktop/mobile compatibility and graceful low-powered operation | Partial | Flat fallback, demand rendering and two-engine desktop tests exist. Physical phone and integrated-GPU machines, Firefox/Edge and preset benchmarks remain. [Performance reports](PERFORMANCE.md), [device checks](DEVICE_CHECKLIST.md). |
| Preserve visual quality, measure bottlenecks and distinguish results from assumptions | Partial | Frozen-clock reference captures and reproducible desktop reports exist. Current release-candidate visual and performance limits remain. [Fixed camera captures](../scripts/model-views.mjs), [performance notes](PERFORMANCE.md). |

### 16. Overall polish

| Features | Status | Evidence or dependency |
| --- | --- | --- |
| Hardware accuracy, material appearance, physical movement, animation timing, sound, screen appearance, authentic conventions, responsiveness and visual consistency | Partial | Current original 3D models, physical controls, procedural sound and LCD render path have narrow desktop evidence. Per-model physical measurements and release visual review remain. [Case study](CASE_STUDY.md), [performance and reference views](PERFORMANCE.md). |
| Loading experience, empty states, errors, accessibility, onboarding and discoverability | Partial | Posters, explicit library errors and account-free boot exist. Test first-use path, feature discovery, accessibility and offline recovery. [Startup coverage](../tests/e2e/startup-poster.spec.ts), [library coverage](../tests/e2e/library.spec.ts), [boot](../client/src/os/apps/BootApp.ts). |
| Recovery and persistence between visits | Partial | Library, console changes and saves persist. Complete backup/restore and durable optional environment/accessory configurations remain. [Profile store](../client/src/store/profile.ts), [game lifecycle e2e](../tests/e2e/game.spec.ts). |

### 17. Flagship quality

| Features | Status | Evidence or dependency |
| --- | --- | --- |
| Polished public experience, fast onboarding and reliable live multiplayer demos | Partial | Existing local functionality supports a demo. Production endpoint, safe invitations and measured first-use path remain. [README](../README.md), [release gates](#infrastructure-and-gates). |
| Independently demonstrable functionality, clear documentation and known limitations | Partial | README, dev lab and original fixtures give a reproducible local demo. Update product documentation after integrated feature checks. [README](../README.md), [emulator dev lab](EMULATORS.md#dev-lab). |
| Accurate parity, compatibility information and comprehensive verification | Partial | The parity and compatibility notes contain verified and approximate details. Complete release-candidate browser/device and visual checks. [Parity](PARITY.md), [emulators](EMULATORS.md), [device checklist](DEVICE_CHECKLIST.md). |
| Reproducible performance benchmarks and engineering case study | Done | Reproduction commands, limitations, raw data and engineering write-up are available. [Performance](PERFORMANCE.md), [emulators](EMULATORS.md), [case study](CASE_STUDY.md). |
| Attribution and licensing | Done | Repository GPL, workspace metadata and public notices landed in [dd7224b](https://github.com/danielbuva/PictoChat/commit/dd7224b). [Licences](LICENSES.md), [licences page](../client/public/licenses/index.html). |

### 18. Execution expectations

| Requirement | Status | Evidence or dependency |
| --- | --- | --- |
| Inventory every feature with completion status and evidence | Done | The preceding sections inventory the vision at this baseline. Update affected rows when integrating changes. |
| Incorporate every feature into the roadmap with prerequisites, dependencies and priority by user value, feasibility, quality and readiness | Planned | The complete roadmap merge follows the public v1 milestone. [Current roadmap](ROADMAP.md), [v1 brief](V1_GOAL.md#after-v10). |
| Preserve working functionality, make reversible decisions, continue development with verification and distinguish partial, blocked and unverified scope | Partial | The open PR and associated tests provide ongoing evidence. Subsequent changes need release-candidate gates and updated statuses. [PR #1](https://github.com/danielbuva/PictoChat/pull/1), [CI](../.github/workflows/ci.yml). |
| Record physical and owner dependencies and keep building | Done | Pending physical evidence and external actions have dedicated records. [Device checklist](DEVICE_CHECKLIST.md), [owner actions](OWNER_ACTIONS.md). |
