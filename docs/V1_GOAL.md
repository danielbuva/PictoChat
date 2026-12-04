# v1.0 goal brief

Ship DualScreen Space at `https://dualscreen.space` for private play and account-free PictureChat invitations. The four consoles, local games, graphics and customization, offline use, scrapbook, local data controls, feedback and the launch operations below form the binding v1 scope. Keep the existing vision as background and suspend further roadmap work. [Release status](STATUS.md) · [Full vision](VISION.md) · [Roadmap](ROADMAP.md)

## How to ship

Work on `revive/vertical-slice` through PR #1, run a Cloudflare Workers preview after the owner confirms deployment access, verify chat between independent networks, obtain the owner’s real-phone approval, then merge and deploy private production from `main`. Keep evidence and owner dependencies current. Record what was exercised on real hardware, desktop browsers and loopback separately. [Launch sequence](LAUNCH.md) · [PR #1](https://github.com/danielbuva/dualscreen-space/pull/1) · [Owner actions](OWNER_ACTIONS.md) · [Deployment and rollback](DEPLOYMENT.md)

Prioritize iOS Safari and Android Chrome alongside desktop Chromium, Safari, Firefox and Edge. Keep default downloads and memory small through lazy loading. Use reproducible matched-camera High captures for hardware work. Keep external reference photos private, and exclude game metadata from networking, telemetry and diagnostics. Any telemetry must be first-party, aggregate and optional. [Device checklist](DEVICE_CHECKLIST.md) · [Performance](PERFORMANCE.md) · [Licences](LICENSES.md)

## v1.0 release checklist

### Virtual hardware

- Ship the original DS, DS Lite, DSi and DSi XL in 3D and Flat View, with their system menus, LCDs, model-appropriate buttons, lid, power, volume, display light or brightness, stylus and DS cartridge slot. Provide accessible alternatives for direct manipulation.
- Keep model-specific materials, motion, sounds and supported haptics. Document sourced dimensions, published hinge stops and virtual stylus clearances. Leave physical feel and unsourced travel measurements open for owner checks. [Hardware evidence](HARDWARE.md) · [Device checklist](DEVICE_CHECKLIST.md)
- Preserve factory and custom shell colors, editable sticker placement and layers, straps and charms, and multiple named console configurations with local save, load and import/export.

### Communication

- Ship private PictureChat with link, QR and room-code invitations, explicit acceptance and account-free joining. Exercise presence, ordered delivery, deduplication, reconnection, private mute and block, and a drawing echoed between two browsers. Record measured latency and parity deviations. [Networking](NETWORKING.md) · [PictureChat parity](PARITY.md)
- Add moderated public PictureChat with a 13+ confirmation, temporary rooms, automated enforcement and owner review of serious escalations. Require the public-room safety, hosted and cost checks and explicit owner approval before opening production. [Public room operations](PUBLIC_ROOMS.md)
- Ship the local drawing scrapbook with save, view, PNG download and file sharing. Give a solo guest a direct invitation action. Share generic link preview metadata with a single original product image. Keep private sessions independent of public-room moderation and hosted sync.

### Gaming

- Run local DS games using the worker-backed melonDS core, with physical and accessible card insertion/ejection, local library management, invalid-file recovery, configurable keyboard/controller input and touchscreen play.
- Verify automatic saves, recovery of a previous generation, save import/export and offline gameplay after the compatible core has been cached. Keep cartridge bytes, filenames, artwork, game identifiers and saves on the device. Use lawful original homebrew for shared tests. [Emulation](EMULATORS.md) · [Local storage and backups](LOCAL_BACKUPS.md)
- Keep the core interface and core-neutral saves suitable for a later emulator comparison. Interactive GBA cartridges require a separate core.

### Experience

- Preserve the default High appearance. Offer persistent Auto, High, Medium and Low presets, advanced settings, lazy model detail, environments and original hardware photography. Compare deliberate visual changes with matched reference renders. [Performance and graphics](PERFORMANCE.md)
- Ship the versioned offline PWA, update recovery, storage usage, a persistence request, versioned local migration and backup/restore, and confirmed device erasure. Verify a returning visitor can reopen the selected console and previously cached game offline.
- Keep setup, private joining and normal controls usable on a short viewport with keyboard, pointer, touch and controller input. Verify reduced motion and WCAG 2.2 AA on the shipped web surfaces. Record representative complete journeys and the assistive technology exercised. Keep gaps and unverified criteria visible in the release status. [Accessibility](ACCESSIBILITY.md)
- Offer local report copy and download, and explicit production feedback submission to the public GitHub tracker. Show the public issue notice and preview any optional scrubbed diagnostics before submission. Keep room data and game information out of diagnostics. Verify one labelled synthetic issue through the hosted preview and close it. [Feedback](FEEDBACK.md)
- Use generic invitation link previews, offer PNG sharing for saved drawings, and surface the invite action when someone is alone. Explain local game ownership and give Safari users a one-time install tip and a route to back up data when persistent storage is unconfirmed. [Local backups](LOCAL_BACKUPS.md) · [Phone checks](DEVICE_CHECKLIST.md)
- Run production-only sampled error reporting with 30-day expiry and isolated cookieless visit counts. Schedule an apex page, hashed asset and WebSocket echo check that emails the operator on failure. Verify the www-to-apex redirect, HSTS, security contact and outbound mail authentication as part of launch. [Monitoring and privacy](DEPLOYMENT.md#production-monitoring-and-limits) · [Owner actions](OWNER_ACTIONS.md#production-domain-and-monitoring)
- Use the DualScreen Space name, the four approved model names and PictureChat across the site and console. Use the DualScreen browser storage namespace. Explain the fresh storage boundary and how to transfer a device backup before switching versions. In Safari on iOS, offer a one-time home-screen hint and remind users to back up when persistent storage is unavailable.
- Publish privacy, terms, attribution, the source offer and a clear unofficial-project notice. Use original artwork, sound, typography and UI. Keep commercial games, proprietary BIOS/firmware, extracted assets and unauthorized download links out of the distribution. Ship COPYING, notices, source details and build instructions with the GPL core. [Licences](LICENSES.md)

### Release gates

- **Functional and distribution checks are hard gates.** Typecheck, unit tests, the private production build, the real Workers runtime tests, the Chromium and WebKit production E2E suites and the standard CI job must pass. Check the served files, headers/CSP, private relay origin and rate-limit behavior, core notices and source hashes, plus relevant visual, save, offline and rollback regressions. Keep the existing CI coverage for the optional build configuration. [Standard CI](../.github/workflows/ci.yml) · [Distribution checks](../scripts/check-dist.mjs)
- **Download budgets are hard gates.** Enforce the existing per-group first-view, model and feature caps for Brotli and gzip. Record and justify any deliberate size change. [Download checker](../scripts/check-downloads.mjs) · [Baselines and documented exceptions](benchmarks/download-baseline.json)
- **Judge timing on the reference machine.** Compare affected startup, model switching, drawing, gameplay, memory and emulator workloads under matched browser, renderer, input and cache conditions on the documented reference machine. Investigate reproducible regressions and retain the measurements and limits. Hosted paired timing is advisory. Archive available samples and label incomplete or inconclusive results. Skip hosted reruns and proceed using standard CI and the reference-machine evidence. [Performance evidence](PERFORMANCE.md) · [Emulator evidence](EMULATORS.md)
- Verify the trusted preview over HTTPS/WSS, a private invitation across independent networks, health checks, and legal contact and retention details before promoting production. Rehearse the Worker rollback and a disposable Convex restore before tagging. Use scoped hosting and Convex access. Record the deployed revision, health and recovery evidence. Real iPhone Safari and Android Chrome runs on the same hosted preview require owner sign-off before merging. Physical hinge and stylus measurements remain deferred. [Deployment](DEPLOYMENT.md) · [Owner actions](OWNER_ACTIONS.md)
- Verify sampled, rate-limited client errors with 30-day retention and payloads limited to diagnostic fields. Check production-only cookieless analytics, scheduled page/asset/WebSocket health and operator failure mail. Confirm the apex redirect, HSTS, public security contact and mail authentication if the domain sends mail. [Deployment](DEPLOYMENT.md) · [Privacy](../client/public/legal/privacy.html)

## Deferred services

| Feature | Launch default and prerequisites |
| --- | --- |
| Hosted sync | Local-only. Local configurations and device archives ship. The candidate has no hosted sync endpoint or client. A future opt-in service needs access control, scoped storage, limits and remote deletion/recovery checks. [Local backups](LOCAL_BACKUPS.md) |
| RetroAchievements | Deferred. No client ships. Direct browser integration requires supported origins, client identity and a credential flow. Hardcore mode also requires third-party approval. [Later owner steps](OWNER_ACTIONS.md#retroachievements) |

## After v1.0

**Suspended.** Stop after the v1 release and moderated public-room handoff. The existing vision and roadmap remain reference material until the owner explicitly authorizes more work. The release status lists the feature decisions and their reasons. [Decisions](STATUS.md#outside-the-v1-launch) · [Vision](VISION.md)
