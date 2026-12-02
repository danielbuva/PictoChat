# Roadmap

PictoChat is becoming a faithful, customizable **virtual handheld**: something you own, handle and personalise, that runs our internet-enabled PictoChat recreation and, with your own game files, Nintendo DS software through browser-based emulation.

The distinguishing feature is **physical ownership**: you collect virtual cartridges, physically insert one into your console, power it on, pick it in the system menu and play on the console's own screens and buttons. It is not "another emulator website".

**Phase 1 (done):** 3D consoles (DS, DS Lite, DSi, DSi XL), system software, PictoChat parity, real multiplayer, customization, flat view, CI. See [BACKLOG.md](BACKLOG.md) and [PARITY.md](PARITY.md).

## Phase 2 — Virtual console and native game emulation

Hard boundaries (apply to every milestone):

- The app never distributes commercial ROMs, proprietary BIOS/firmware, commercial artwork, extracted Nintendo assets, or links to unauthorized downloads.
- Game files, saves, artwork and metadata stay in the user's browser (IndexedDB / OPFS). Nothing is uploaded, scraped, logged, or sent over the multiplayer connection — enforced by an automated network-capture test.
- BIOS/firmware, if a core needs them, are imported locally by the user and never bundled.
- PictoChat keeps working with no game, BIOS or firmware present.
- Emulator licences (GPL) are honoured: source offer, licence texts, attribution ([LICENSES.md](LICENSES.md)).
- Test fixtures are our own or permissively licensed homebrew, and never part of the production library or served assets.

### Milestone 1 — Emulator feasibility
- [x] Survey current upstream: melonDS, DeSmuME, EmulatorJS cores, other WASM ports (desmume-wasm, NooDS…); DraStic techniques (public sources only)
- [x] Our own homebrew test ROMs (dual-screen patterns, input echo, touch, audio, saves, 3D load), built reproducibly
- [x] Reusable benchmark harness; ≥2 cores under identical workloads (speed vs hardware, fps, frame-time percentiles, audio underruns, input latency, memory, init/load time, main-thread blocking, save round-trip)
- [x] Configurations: standalone, in virtual console, full 3D + accessories, CPU-throttled, graphics-quality variants
- [x] Select a baseline core from measured evidence; dual-screen prototype — melonDS, see [EMULATORS.md](EMULATORS.md)

### Milestone 2 — Integrated virtual console
- [ ] Emulator output on the console's own 3D screens (and flat view)
- [ ] Physical/virtual buttons, touch, keyboard and gamepad routed to the core
- [ ] Audio (AudioWorklet), volume slider, lid sleep/pause, power off, visibility pause
- [ ] Automated integration tests with lawful test ROMs

### Milestone 3 — Physical cartridges
- [ ] Local import → virtual cartridge (stable identity, editable label, optional user artwork)
- [ ] Collection; pick up, inspect, align, insert, eject with resistance and snapping; per-model slots
- [ ] Powered-on insertion/removal behaves like the hardware
- [ ] System menu detects the inserted card and launches it
- [ ] Save persistence, export/import, quota and eviction handling, corrupted/missing file recovery
- [ ] Accessible one-tap "insert and play" alternative

### Milestone 4 — Performance and reliability
- [ ] Profile real bottlenecks; worker execution, SIMD/threads where hosting allows, efficient framebuffer→texture path, adaptive quality
- [ ] Cross-origin isolation (if threads need it) without breaking multiplayer or deployment
- [ ] Interruption tests: refresh, tab hide, crash, storage failure, model switch mid-game
- [ ] PictoChat regression suite stays green

### Milestone 5 — Flagship quality
- [ ] Physical interaction polish, onboarding, error handling
- [ ] Browser compatibility matrix; reproducible benchmarks; architecture docs
- [ ] Deferred physical-device checklist ([DEVICE_CHECKLIST.md](DEVICE_CHECKLIST.md))
- [ ] Deployment readiness (licence obligations met; deploy itself stays the owner's call)

## Later (not scheduled)
- Cartridge cases and packaging
- Customizable physical spaces for consoles and collections
- Game Boy Advance cartridges on compatible models (original DS, DS Lite)
- Optional authentic firmware boot mode with user-provided files
- Offline / PWA operation
- Save-state portability where feasible
- More console generations and accessories
- Advanced accessibility controls
- Multiplayer game emulation (local wireless over the internet), subject to feasibility
- Integration between emulator-native wireless and our PictoChat network
