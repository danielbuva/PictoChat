# Release and vision status

DualScreen Space v1 ships private PictureChat invitations and moderated public rooms alongside the four consoles, local games, graphics, offline play, scrapbook, device data and feedback. PR #1 is the release candidate. [Launch scope](V1_GOAL.md) · [Launch steps](LAUNCH.md) · [PR #1](https://github.com/danielbuva/dualscreen-space/pull/1)

## v1.0 checklist

| Feature | Status | Evidence or remaining check |
| --- | --- | --- |
| Four consoles and controls | Done locally | Published DSi/XL hinge stops. Original DS and Lite use approximate poses. [Hardware](HARDWARE.md#hinge-stops-and-travel) |
| Graphics, customization, photography | Done locally | Presets, local configurations, shell editing and photos have browser coverage. [Graphics](PERFORMANCE.md#graphics-presets) |
| Moderated public PictureChat | v1 launch gate | Production opens after the isolated hosted moderation test, DMCA registration and published agent details, verified Turnstile, scoped relay credentials, moderation mail and owner approval. Worker and Convex pass on loopback. [Owner actions](OWNER_ACTIONS.md#needed-for-public-rooms) · [Operations](PUBLIC_ROOMS.md) |
| Private PictureChat | Done on loopback | Link, code, QR, A–D, Copy, reconnect, mute and block. Hosted cross-network check pending. [Parity](PARITY.md) · [Workers relay](DEPLOYMENT.md#loopback-load-and-cost-estimate) |
| DS games and saves | Done on desktop fixtures | Committed save generations survive reload, contention and controlled interruption. [Saves](../tests/e2e/game.spec.ts) · [Process loss](benchmarks/save-process-loss-ad412ee.json) |
| Offline console and gameplay | Done on loopback | Cached shell, models and game core reopen offline. [Browser tests](../tests/e2e/offline.spec.ts) · [Save rollback](benchmarks/offline-save-rollback-68f094c.json) |
| Scrapbook and device data | Done on desktop | Local PNG, storage persistence, backup, restore and erasure. [Local backups](LOCAL_BACKUPS.md) |
| Startup | Done on reference desktop | Returning 3D median 245.8 ms across four final runs. [Measurements](PERFORMANCE.md#returning-3d-preload-graph) |
| Onboarding and WCAG 2.2 AA | Partial | Native setup and readable chat passed keyboard checks. Full WCAG review remains open. [Accessibility](ACCESSIBILITY.md#private-workers-candidate) |
| Local feedback | Done locally | Copy or download a report with optional previewed diagnostics. [Feedback](FEEDBACK.md) |
| GitHub issue feedback | Done on fixtures | The production relay is gated by credentials. A labelled issue through the hosted preview remains. [Feedback](FEEDBACK.md) |
| Rebrand, link cards and sharing | Done locally | DualScreen Space install and invitation metadata, the four branded consoles, PNG sharing and private invitations are covered locally. Hosted private feedback and phone approval remain. [Release tests](../tests/e2e/release.spec.ts) |
| iOS install and backup guidance | Done on browser fixtures | One-time Safari tab hint and direct backup action. Real phones pending. [Phone checks](DEVICE_CHECKLIST.md#before-approving-the-v1-preview) |
| Legal pages and GPL | Done locally | The operator supplied active designation `DMCA-1088522`, effective December 4, 2026. The copyright page lists the agent and routes notices and counter-notices to `copyright@dualscreen.space`. The updated page must reach production before public rooms open. [Copyright](../client/public/legal/copyright.html) · [Licences](LICENSES.md) |

### Infrastructure and gates

| Gate | Status | Evidence or remaining check |
| --- | --- | --- |
| Unit, typecheck, build, Worker and browser tests | Hard gates | 575 unit and 21 Workerd tests pass locally. Chromium and WebKit must pass on the exact release SHA. [CI](../.github/workflows/ci.yml) |
| Compressed bytes | Hard gates | 112 private, feedback and production groups apiece. 117 opt-in public groups. [Caps](benchmarks/download-baseline.json) |
| Runtime | Reference desktop measurement | Hosted pairs are manual and advisory. [Performance](PERFORMANCE.md#runtime-budgets) |
| Security and recovery | Local security review passed | The local Convex restore verified 12 application tables, the rate limiter and prior erasure replay. Hosted headers, report logs, Worker rollback and hosted restore remain. [Deployment](DEPLOYMENT.md#local-verification) |
| Preview and production | Hosted sign-off pending | Private preview has served HTTPS and a synthetic drawing exchange. A later preview smoke encountered a 404 on a fingerprinted entry asset. The workflow now waits for the locally built release and validates its assets before the relay smoke. The pinned replacement preview, hosted moderation, feedback, retention, real phones and production approval need receipts. [Preview run](https://github.com/danielbuva/dualscreen-space/actions/runs/47441300069) · [Owner actions](OWNER_ACTIONS.md#needed-for-v1-launch) |
| Error reports, analytics and monitoring | Hosted verification pending | The owner confirmed a verified Cloudflare recipient behind the public routing address. Set the private recipient as `OPERATOR_ALERT_EMAIL` and verify health and moderation delivery. [Monitoring](DEPLOYMENT.md#production-monitoring-and-limits) |
| Domain and security policy | Placeholder Worker pending | Create `dualscreen-space`, attach the apex as a Custom Domain, wait for TLS and set Worker secrets. The owner confirmed Workers Scripts, Workers KV Storage and Account Settings token permissions. [Dashboard steps](OWNER_ACTIONS.md#production-domain-and-monitoring) |
| Convex deployment and backup | Hosted execution pending | The owner confirmed the preview and production GitHub deploy keys and production `GITHUB_ISSUES_TOKEN` and `FEEDBACK_SECRET`. Protected GitHub jobs checkpoint selected Convex deployments before pushing and deploying Workers. [Launch sequence](LAUNCH.md) |

### Outside the v1 launch

| Feature | Launch state | Reason |
| --- | --- | --- |
| Hosted sync | Deferred (post-v1) | Local configuration and backup ship. Remote access and erasure remain unimplemented. |
| RetroAchievements | Deferred (post-v1) | No client ships while direct browser integration and third-party approval are unresolved. |
| GBA/mGBA | Deferred (post-v1) | The DS core ships. GBA needs a separately evaluated core. |
| Save states and rewind | Deferred (post-v1) | In-game saves ship. Rewind and states require core support. |
| Microphone and camera | Deferred (post-v1) | Capture requires permissions, consent and core integration. |
| System language settings | Deferred (post-v1) | English ships. Other languages require localization and layout checks. |
| User-supplied firmware boot | Deferred (post-v1) | The internal boot path ships. Firmware needs separate compatibility and legal review. |
| Wear materials | Deferred (post-v1) | Weathered surfaces require new assets and visual tests. |
| Cases and packaging | Deferred (post-v1) | The console and DS card ship. Separate case and packaging assets remain out of scope. |
| Playtime stats | Deferred (post-v1) | Tracking and storage semantics remain undefined. |
| Flexible screen layouts | Deferred (post-v1) | The console and fixed Flat/Book layouts ship. |
| Measured hinge stops and travel | Deferred (post-v1) | Published DSi 155° and XL 120°/155° ship. Original DS/Lite poses are approximate. |
| Physical stylus measurements | Deferred (post-v1) | Fit and release feel require original hardware. |

## Product vision

This inventory follows the sections in [VISION.md](VISION.md). The launch checklist above sets release scope. These rows preserve existing evidence and known gaps as reference.

### 1. Virtual hardware

| Features | Status | Evidence or dependency |
| --- | --- | --- |
| Original DS, DS Lite, DSi and DSi XL | Done | Four distinct console builders and model selection. [Model loaders](../client/src/hardware/loadModel.ts), [model-switch coverage](../tests/e2e/model-screens.spec.ts). |
| Faithful proportions and appearance, model plastics and physical characteristics | Partial | The four High bodies and eight active LCDs meet documented tolerances, with matched-camera comparisons for corrected geometry. Model-specific surface properties and physical interaction timing still need broader physical comparison. [Hardware measurements](HARDWARE.md), [materials](../client/src/hardware/models/modelMaterials.ts). |
| Interactive hinges/lids and tactile animated buttons | Done | Lid drag, spring motion and button travel are built. [Stage](../client/src/hardware/Stage.tsx), [shared model](../client/src/hardware/models/Handheld.tsx). |
| Functional physical buttons, D-pad and shoulders, removable and interactive stylus | Done | Mesh input and stylus controls exist. Accessible alternatives are tracked in the v1 hardware checklist. [Shared model](../client/src/hardware/models/Handheld.tsx), [hardware types](../client/src/hardware/types.ts). |
| Power and communication LEDs, volume and brightness | Done | Virtual power/connection drive indicators and settings drive sound and backlight. [Stage](../client/src/hardware/Stage.tsx), [System](../client/src/os/System.ts). |
| Functional cartridge slots | Partial | DS slot is live with geometry and insertion state. Concurrent and replacement insertion passed locally after [1adb2ec](https://github.com/danielbuva/dualscreen-space/commit/1adb2ec). Hosted and device verification remain. [Cartridge shelf](../client/src/hardware/cartridge/CartridgeShelf.tsx), [insert test](../tests/e2e/library.spec.ts). |
| Game Boy Advance slots on original DS and DS Lite | Deferred (post-v1) | Physical slot geometry ships. Interactive GBA cards depend on a separate GBA core. [Emulator assessment](EMULATORS.md) |
| Microphone and camera on compatible models | Deferred (post-v1) | Device permissions, capture and emulator input require a separate implementation. Original hardware photography already renders locally. |
| Authentic sleep/wake and power on/off | Partial | Lid-driven sleep, wake and power transitions have code and browser tests. Model timing, haptics and real-device interactions need comparison. [System](../client/src/os/System.ts), [game e2e](../tests/e2e/game.spec.ts). |
| Authentic physical interaction sounds and mobile haptics | Partial | Original synthesized mechanical cues and capability-gated vibration respond to direct 3D interaction. Each model's A button was exercised in both desktop engines. Phone sound and actuator behaviour remain unverified. [Hardware feedback](HARDWARE.md#mechanical-sounds-and-vibration), [device checklist](DEVICE_CHECKLIST.md). |
| Free Inspect camera, dedicated Play angles and smooth transitions | Done | Orbit/pan, model-framed Play and eased camera transitions exist. [Stage](../client/src/hardware/Stage.tsx), [play poses](../client/src/hardware/playPose.ts), [orientation coverage](../tests/e2e/orientation.spec.ts). |

### 2. System software

| Features | Status | Evidence or dependency |
| --- | --- | --- |
| Model-specific system menus, startup sequences and original menu animations/typography/sounds/transitions | Partial | DS and DSi family styles and original boot art exist. See verified and approximate behaviours in [parity](PARITY.md). [Boot](../client/src/os/apps/BootApp.ts), [DS menu](../client/src/os/apps/MenuApp.ts), [DSi menu](../client/src/os/apps/DSiMenuApp.ts), [firmware-switch coverage](../tests/e2e/model-screens.spec.ts). |
| Clock/calendar, user profiles, nicknames/personal messages, birthday, favourite colours and date/time | Done | These settings persist and appear in the appropriate menu or chat view. [Settings app](../client/src/os/apps/SettingsApp.ts), [profile store](../client/src/store/profile.ts), [system tests](../tests/unit/client-console.test.ts). |
| System language settings | Deferred (post-v1) | The English firmware ships. Localized strings, fonts and layout need translation and verification. |
| App launching, cartridge recognition | Done | The OS launches registered apps and recognizes an inserted DS card. [System](../client/src/os/System.ts), [game e2e](../tests/e2e/game.spec.ts). |
| Model-specific system features | Partial | DSi carousel and DS-specific menu behaviour exist. Distinct DSi applications and compatible GBA actions remain. [DSi routing coverage](../tests/unit/os/dsiRouting.test.ts), [DS menu](../client/src/os/apps/MenuApp.ts). |
| Optional user-supplied authentic firmware experience | Deferred (post-v1) | Local BIOS/firmware loading and compatibility need a separate implementation and legal review. [Emulators](EMULATORS.md) |

### 3. PictureChat

| Features | Status | Evidence or dependency |
| --- | --- | --- |
| Rooms A–D, 16 participants each, counts and presence, join/leave notifications, nicknames and colours | Done | The room logic, rendered roster/banner and capacity tests cover these functions. [Parity](PARITY.md), [network e2e](../tests/e2e/network.spec.ts), [hub tests](../tests/unit/hub.test.ts). |
| Real-time internet communication between users | Partial | Relay works across browser connections with loopback p95/load data. A deployed internet test remains. [Networking](NETWORKING.md), [latency evidence](PERFORMANCE.md#results-after-the-performance-pass-2026-12-01). |
| Handwritten and freehand drawing, drawing tools and eraser, keyboard pages/character sets, typed and handwritten ink together | Done | Pens, eraser, kana and other keyboard pages, drag/drop and unified bitmap compose are implemented. [Parity](PARITY.md), [composer](../client/src/apps/picturechat/composer.ts), [kana tests](../tests/unit/picturechat-kana.test.ts). |
| Copy/modify messages, history interaction, participant-specific navigation and DSi rainbow pen | Done | Copy takes the lowest visible drawing. Shoulder buttons browse history and play it forward. Tap a nickname for its profile. Both desktop engines exercised DSi rainbow-pen toggling after use of the eraser. [Parity](PARITY.md), [browser tests](../tests/e2e/picturechat-parity.spec.ts). |
| Faithful interface dimensions and appearance, authentic interaction sounds | Partial | The original app's interaction conventions inform an independently rendered canvas UI and synthesized sounds. Matrix records unverified or approximate details. [Parity](PARITY.md), [layout tests](../tests/unit/picturechat-layout.test.ts), [sound e2e](../tests/e2e/sounds.spec.ts). |
| Reliable ordered delivery, identical message appearance and graceful reconnect | Done | Canonical sequence, replay cursor and indexed bitmap rendering are verified for local browser traffic. Real-device return-to-app stays in the device checklist. [Networking](NETWORKING.md), [browser coverage](../tests/e2e/chat.spec.ts), [network e2e](../tests/e2e/network.spec.ts). |
| Account-free communication and private sessions | Done | A session link joins a private code space without accounts. [Session](../client/src/apps/picturechat/session.ts), [networking](NETWORKING.md#private-vs-public-sessions). |
| Shareable invitations and room codes | Done | Links and local QR codes target a room. Guests can enter a code or accept the room link. [Invitation coverage](../tests/e2e/invitations.spec.ts). |
| Optional public sessions with safety protections | Partial | The public relay uses a separate Durable Object and the Convex policy backend. Loopback tests cover consent, private isolation, guest erasure, limits and the runtime gate. Hosted checks remain. [Public relay](../convex/README.md#relay-interface), [browser cases](../tests/e2e/public-rooms.spec.ts). |
| Block, mute and report | Partial | Private mute and bidirectional block persist across rooms in one invitation and can be reversed in People. Public checks cover immediate report hiding, serious escalation, owner mute and reversal, and appeals through the local relay. Hosted operator delivery remains. [Safety features](NETWORKING.md#safety-features), [public moderation](../convex/README.md). |

### 4. Game emulation

| Features | Status | Evidence or dependency |
| --- | --- | --- |
| Run user-provided DS files, dual screens, physical buttons, touchscreen and keyboard | Done | End-to-end homebrew runs show local import, dual-screen output and input. [Game coverage](../tests/e2e/game.spec.ts), [core bridge](../client/src/emu/GameHost.ts). |
| Play user-provided GBA files on compatible models | Deferred (post-v1) | melonDS runs DS games. mGBA evaluation and integration need a separate compatibility and licensing assessment. [Emulators](EMULATORS.md) |
| Controller support | Partial | Simulated standard controllers power on the console, navigate the HUD and Flat dialogs, and return to a running homebrew game with their remaps intact. Physical controller and device compatibility remain unverified. [Polling](../client/src/input/keyboard.ts), [bindings](../client/src/input/bindings.ts), [device checks](DEVICE_CHECKLIST.md). |
| Custom mappings | Done | Keyboard and controller remapping ship. Microphone capture is deferred in the hardware row. [Input tests](../tests/e2e/input.spec.ts) |
| Game audio | Done | AudioWorklet and volume integration exist with underrun metrics in tested desktop workloads. Phone audio remains unverified. [Audio](../client/src/emu/audio.ts), [benchmarks](EMULATORS.md#results-headless-desktop-chromium-m2-pro). |
| In-game saves, backups, import/export | Partial | The versioned library recovers committed saves after desktop browser process termination. Both committed generations survived each transition in a local offline deployment and rollback rehearsal. Portable multi-core conversion and physical-device interruption checks remain open. [Library](../client/src/library/index.ts), [process loss](benchmarks/save-process-loss-ad412ee.json), [offline rollback](benchmarks/offline-save-rollback-68f094c.json). |
| Save states and rewind where supported | Deferred (post-v1) | Core snapshot compatibility, storage limits and recovery need validation. Regular cartridge saves ship in v1. |
| Suspend/resume and lid behaviour | Done | Core pause/resume and lid input are wired. Visibility and lid cases are covered with lawful fixtures. [Game app](../client/src/apps/game/GameApp.ts), [lifecycle coverage](../tests/e2e/game.spec.ts). |
| Fast-forward | Partial | Benchmark core speed control exists. A production UI, pacing policy and capability checks remain. [Speed contract](../client/src/emu/types.ts). |
| Fullscreen gameplay | Planned | Browser fullscreen workflow remains. [View controls](../client/src/ui/Hud.tsx). |
| Flexible screen layouts | Deferred (post-v1) | Flat View and existing orientations ship. Arbitrary resizing and placement need input-coordinate and layout verification. |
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
| Rearrangeable collection, organizers, physical cases and customizable packaging | Deferred (post-v1) | Cases, packaging and shelf organization need original models and interaction design. The local card library ships. |
| Playtime statistics, last-played and completion tracking | Deferred (post-v1) | Usage history needs a separate local tracking and retention design. |

### 7. Console customization

| Features | Status | Evidence or dependency |
| --- | --- | --- |
| Swap generations, authentic-colour approximations, metallic finishes and persistent personalization | Done | Per-model palettes include metallic choices, with state restoration and live model swaps. [Palettes](../client/src/hardware/palettes.ts), [store](../client/src/store/profile.ts), [swap e2e](../tests/e2e/model-screens.spec.ts). |
| Custom shell colours, transparent/translucent shells, custom button colours, custom styluses, faceplates and screen protectors | Partial | Each model supports its factory finishes and an editable RGB shell colour. Transparent mouldings, custom button and stylus colours, faceplates and protectors remain. [Palettes](../client/src/hardware/palettes.ts), [customization controls](../client/src/ui/Hud.tsx). |
| Wrist straps, stickers and multiple simultaneous decorations | Done | Capped accessory selections save and render together. [Catalog](../client/src/hardware/accessories/catalog.ts), [catalog tests](../client/src/hardware/accessories/catalog.test.ts). |
| Decals, rhinestones, user sticker artwork, free placement, rotation/resizing/layering | Partial | The six original stickers can be positioned, rotated, scaled and layered on the outer lid. User artwork, decals and rhinestones remain. [Shell editor](../client/src/hardware/accessories/ShellEditor.tsx), [configuration validation](../client/src/configurations/format.ts), [sticker rendering](../client/src/hardware/accessories/Stickers.tsx). |
| Scratches, scuffs, aged/yellowed plastics, worn buttons and fingerprints | Deferred (post-v1) | Wear materials need authored surfaces and visual/performance validation. |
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
| Desk/tabletop, bedroom, outdoor environments, customizable backgrounds/surfaces, day/night/sunset | Partial | Desk and Bedroom have original scene models and saved Day, Sunset and Night lighting. Outdoor environments and editable surfaces and backgrounds remain. [Environments](ENVIRONMENTS.md). |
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
| Automatic local saving and recovery after interruptions | Partial | Core crash, refresh, quota, direct tab closure and contended save generations are covered with local homebrew fixtures. Device archives support recovery after local storage loss. Physical eviction and OS process crash checks remain. [Game lifecycle e2e](../tests/e2e/game.spec.ts). |
| Export/import console configurations, complete backups, cross-device sync | Partial | Versioned JSON profiles cover console appearance and accessories, and device archives include local user data and imported games. Optional cross-device sync remains planned. [Configuration format](../client/src/configurations/format.ts), [device archives](LOCAL_BACKUPS.md). |
| Custom keyboard shortcuts and controller mappings, fullscreen | Partial | Games → Controls exposes persistent keyboard and gamepad mappings. Shell shortcuts and fullscreen actions remain. [Bindings](../client/src/input/bindings.ts), [HUD](../client/src/ui/Hud.tsx). |
| Accessible flat mode, mobile-friendly alternatives, sizes and orientations | Partial | Flat View exposes labelled screens, keyboard and pointer input, and system controls on the first offline launch. Desktop Chromium and WebKit covered narrow touch and book layouts. Physical phone, screen reader and physical controller checks remain. [Flat view](../client/src/ui/FlatView.tsx), [orientation tests](../tests/e2e/orientation.spec.ts). |
| Adjustable brightness and volume | Done | OS/physical controls change backlight and game/UI volume. Phone mute/autoplay are device checks. [System](../client/src/os/System.ts), [game e2e](../tests/e2e/game.spec.ts). |
| Adjustable visual quality and auto adaptation | Done | Auto, High, Medium, Low and Advanced settings apply through the normal UI. [Presets and throttle measurements](PERFORMANCE.md#graphics-presets). |
| Reduced motion options | Partial | Chromium, WebKit and Firefox verified live changes in chat and in the 3D scene. The base, charms and straps settle when reduction turns on. The lid and orbit continue to follow direct pointer movement. Automated High captures checked accessory clearance across all four models. Native operating-system toggles and an app-specific override remain. [Chat test](../tests/e2e/chat.spec.ts), [scene tests](../tests/e2e/console-motion.spec.ts), [hanging accessories tests](../tests/e2e/hanging-motion.spec.ts), [device checks](DEVICE_CHECKLIST.md). |
| Storage usage, data portability, account and data deletion | Partial | The storage meter and archives provide local portability. Confirmed device erasure clears local data, and a separate action deletes the public guest identity and contributions. Future account deletion remains planned. [Device backups](LOCAL_BACKUPS.md), [public recovery](CONVEX_RECOVERY.md). |

### 14. Content ownership and privacy

| Features | Status | Evidence or dependency |
| --- | --- | --- |
| Exclude commercial ROMs, proprietary BIOS/firmware, commercial artwork, extracted assets and unauthorized links | Done | Current shipping asset inventory is original and includes a lawful reimplementation of game boot support. Homebrew fixture exclusions run on the build. Keep those checks when adding features. [Licences](LICENSES.md), [distribution check](../scripts/check-dist.mjs), [core notices](../client/public/cores/melonds/THIRD-PARTY-NOTICES.txt). |
| User-provided files and fully local game content, including absence from analytics, uploads and social traffic | Partial | Local DS imports/saves and no game data in captured traffic for the import test. Retail BIOS, firmware and artwork flows still need product coverage, and future reporting/social paths must preserve the boundary. [Local storage](../client/src/library/browser.ts), [network-capture test](../tests/e2e/library.spec.ts). |
| Privacy for personal information, messages, recordings, photos, saves and original creative work | Partial | The privacy page covers transient private chat, public moderation, local saves, photos and backups. Private invites use origin-only referrers, and private reports use opaque references. The production contact and retention details, and policies for future shared creative work, remain open. [Privacy page](../client/public/legal/privacy.html), [networking](NETWORKING.md), [owner actions](OWNER_ACTIONS.md#hosting-and-public-moderation). |
| Clear unofficial status, respect for IP and attribution | Partial | Footer, boot and repository docs identify an independent project using original assets. Public licences are in [dd7224b](https://github.com/danielbuva/dualscreen-space/commit/dd7224b). Terms and install/store metadata need release evidence. [Footer](../client/src/ui/Hud.tsx), [licences](LICENSES.md). |

### 15. Performance and quality

| Features | Status | Evidence or dependency |
| --- | --- | --- |
| Fast initial/repeat load, smooth interaction/frame rate, minimal drawing delay and reliable real-time traffic | Partial | Demand rendering and cached startup reduced returning-visit FCP in the paired 4× desktop runs. A recorded local candidate measured 336 ms cold and 112 ms returning to the first visible console at a wide desktop size, with 16.7 ms median draw and gameplay frame intervals. Hosted timing is advisory. Deployed private-relay latency remains unverified. [Local runtime](PERFORMANCE.md#local-release-candidate-measurements), [4× startup results](PERFORMANCE.md#paint-scheduling-on-cached-returns). |
| Gameplay latency, sustained full speed and stable audio | Partial | Multiple synthetic and representative workloads reach full speed in desktop tests. Input latency and audio underruns are reported for the tested browser/configuration. Phone limits remain unverified. [Emulator reports](EMULATORS.md). |
| Memory and battery, efficient background work | Partial | Visibility pauses the game. The runtime benchmark tracks JS heap and geometry buffer bytes, and the emulator benchmark covers WASM memory. Driver memory, background budget and physical battery and thermal data remain. [Runtime metrics](PERFORMANCE.md#runtime-budgets), [game lifecycle coverage](../tests/e2e/game.spec.ts), [device checks](DEVICE_CHECKLIST.md). |
| Ordinary hardware, desktop/mobile compatibility and graceful low-powered operation | Partial | Flat fallback, demand rendering and throttled desktop preset results are available. Headless Firefox on `0f144ac` passed 111 cases and reported one keyboard test failure because Tab stopped on a scrollable region before its first button. The corrected test passed on all three desktop engines. The subsequent local Firefox suite passed 113 cases, including live reduced motion, with six fixture-only skips. Stock Firefox and Edge on physical hardware, phone and integrated-GPU results remain pending. [Stylus keyboard test](../tests/e2e/stylus-accessibility.spec.ts), [preset results](PERFORMANCE.md#graphics-presets), [device checks](DEVICE_CHECKLIST.md). |
| Preserve visual quality, measure bottlenecks and distinguish results from assumptions | Partial | Frozen-clock reference captures and reproducible desktop reports exist. Current release-candidate visual and performance limits remain. [Fixed camera captures](../scripts/model-views.mjs), [performance notes](PERFORMANCE.md). |

### 16. Overall polish

| Features | Status | Evidence or dependency |
| --- | --- | --- |
| Hardware accuracy, material appearance, physical movement, animation timing, sound, screen appearance, authentic conventions, responsiveness and visual consistency | Partial | Current original 3D models, physical controls, procedural sound and LCD render path have narrow desktop evidence. Per-model physical measurements and release visual review remain. [Case study](CASE_STUDY.md), [performance and reference views](PERFORMANCE.md). |
| Loading experience, empty states, errors, accessibility, onboarding and discoverability | Partial | Desktop browser tests cover fallback startup posters, explicit library errors, first-time setup through a sent drawing and offline recovery. Real first use, touch ergonomics and assistive technology still need verification. [Startup coverage](../tests/e2e/startup-poster.spec.ts), [first-visit coverage](../tests/e2e/onboarding.spec.ts), [offline coverage](../tests/e2e/offline.spec.ts), [device checks](DEVICE_CHECKLIST.md). |
| Recovery and persistence between visits | Partial | A versioned Device Data archive backs up and restores the local library, save generations, settings and original creations. Desktop tests cover local appearances, environment preferences and staged offline updates. Optional cross-device recovery and physical eviction checks remain. [Device backups](LOCAL_BACKUPS.md), [backup browser tests](../tests/e2e/device-data.spec.ts), [game lifecycle e2e](../tests/e2e/game.spec.ts). |

### 17. Flagship quality

| Features | Status | Evidence or dependency |
| --- | --- | --- |
| Polished public experience, fast onboarding and reliable live multiplayer demos | Partial | Desktop loopback covered first-use setup through a server-echoed drawing, account-free private links and a 200-client relay workload. The preview and production endpoints and phone first use still need evidence. [README](../README.md), [onboarding timing](PERFORMANCE.md#first-visit-through-flat-view), [release gates](#infrastructure-and-gates). |
| Independently demonstrable functionality, clear documentation and known limitations | Partial | README, dev lab and original fixtures give a reproducible local demo. Update product documentation after integrated feature checks. [README](../README.md), [emulator dev lab](EMULATORS.md#dev-lab). |
| Accurate parity, compatibility information and comprehensive verification | Partial | The parity and compatibility notes contain verified and approximate details. Complete release-candidate browser/device and visual checks. [Parity](PARITY.md), [emulators](EMULATORS.md), [device checklist](DEVICE_CHECKLIST.md). |
| Reproducible performance benchmarks and engineering case study | Done | Reproduction commands, limitations, raw data and engineering write-up are available. [Performance](PERFORMANCE.md), [emulators](EMULATORS.md), [case study](CASE_STUDY.md). |
| Attribution and licensing | Done | Repository GPL, workspace metadata and public notices landed in [dd7224b](https://github.com/danielbuva/dualscreen-space/commit/dd7224b). [Licences](LICENSES.md), [licences page](../client/public/licenses/index.html). |

### 18. Execution expectations

| Requirement | Status | Evidence or dependency |
| --- | --- | --- |
| Inventory every feature with completion status and evidence | Done | The preceding sections inventory the vision at this baseline. Update affected rows when integrating changes. |
| Roadmap expansion | Suspended | The current authorization covers v1 and moderated public rooms. [Goal boundary](V1_GOAL.md#after-v10) |
| Preserve working functionality, make reversible decisions, continue development with verification and distinguish partial, blocked and unverified scope | Partial | The open PR and associated tests provide ongoing evidence. Subsequent changes need release-candidate gates and updated statuses. [PR #1](https://github.com/danielbuva/dualscreen-space/pull/1), [CI](../.github/workflows/ci.yml). |
| Record physical and owner dependencies | Done | The preview phone runs and later hardware measurements are tracked separately. [Owner actions](OWNER_ACTIONS.md) |
