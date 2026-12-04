# PictoChat — a dual-screen handheld in your browser

Open the lid, slide the power switch, pick your favourite colour, and draw to your friends in Chat Room A — on a 3D handheld you can turn over in your hands, in real time, from any browser.

![The 3D console in play view](docs/media/hero.png)

> **Unofficial fan recreation.** Independently developed; not affiliated with, endorsed by, or connected to Nintendo. "Nintendo DS", "DSi" and "PictoChat" are trademarks of their owner and are used only to describe what this project recreates. No Nintendo code, firmware, fonts, sounds, logos or extracted 3D assets are used — every model, glyph and sound here is original.

## What it is

- **A physical object, not a web page.** Four procedurally modelled consoles — original DS, DS Lite, DSi, DSi XL — with a hinge you drag open, buttons that travel, a D-pad that rocks, power and volume sliders, indicator LEDs that pulse in sleep, a stylus, and charms that swing on their cords.
- **The system software you remember.** Warning screen, first-boot setup, the DS Lite menu with its analog clock and calendar, settings for nickname, message, favourite colour, birthday, date/time, alarm and brightness; closing the lid puts the console to sleep.
- **PictoChat, faithfully.** Rooms A–D, 16 people each, the ruled message box with your name tag, thin/thick pen and eraser, five keyboard pages with drag-and-drop characters, scrolling history, COPY to remix anyone's drawing, join/leave banners, and the DSi rainbow pen on DSi models. See the [parity matrix](docs/PARITY.md).
- **A local scrapbook.** Open Scrapbook to keep a draft or the selected chat message and download it as a PNG.
- **Real multiplayer.** Invite friends to a room by link, QR code or typed room code. Messages are ink bitmaps, so a drawing is byte-identical on every device.
- **Shell design.** Choose Accessories → Design shell to pick a custom colour and arrange the original stickers on the lid. Drag or use the keyboard, then adjust their rotation, size and layer order.
- **Console photography.** Open Accessories → Photograph console to compose with a free camera, choose lighting and save a PNG. The photo shows your console and accessories with blank screens. Compatible browsers can also share the file.
- **Saved consoles.** Open Accessories → Saved consoles to keep named model, shell and accessory combinations. Export a configuration as JSON and import it on another device. Factory selections retain the v1 format. Custom colours or sticker transforms use v2.
- **Your own game cards.** Import a Nintendo DS game file you have the right to use, insert its card and launch it from the system menu. The library and saves stay in your browser. A previously loaded core can play offline.

| | |
| --- | --- |
| ![DS Lite menu with clock and calendar](docs/media/menu.png) | ![DSi XL with the DSi-style icon menu](docs/media/dsi-menu.png) |
| ![Original DS in Platinum Silver](docs/media/original-ds.png) | ![Charms and a strap resting beside the console](docs/media/charms.png) |

<p align="center"><img src="docs/media/phone-flat.png" width="260" alt="Flat view on a phone"></p>

## Run it locally

Use Node 22, the version used in CI.

```bash
npm install
npm run dev
```

Open <http://localhost:5173>. The URL gains a `?s=CODE` invite code — open the same URL in a second browser (or a private window) to chat with yourself. On another device on your network, use `npm run dev -- --host` and your machine's LAN address.

Production build, served by the real server on one port:

```bash
npm run build && npm start   # http://localhost:8787
```

### Controls

| Console | Keyboard | Gamepad |
| --- | --- | --- |
| Touch screen | mouse / touch / pen on the bottom screen | — |
| D-pad | arrow keys | D-pad / left stick |
| A / B / X / Y | X / Z / S / A | right face buttons (DS layout) |
| L / R | Q / W | shoulders |
| Start / Select | Enter / Right Shift | Start / Select |

With a standard controller connected, press the mapped A button on **Power on**. During play, click the spare button named on connection (normally the right stick) or hold the right stick up for a moment. Up/down moves focus through the page or the open dialog. Left/right adjusts a focused setting. Your mapped A selects and B goes back. Release held buttons before returning to play. Games → Controls shows your mappings.

Text entry and browser-protected actions such as file pickers, clipboard access and system sharing can require a keyboard, pointer or touch. Connect the controller once while online to make its page controls available on an offline reload.

While composing in PictoChat the physical keyboard types into the message box (Enter sends; leave with the Exit button on the touch screen). **Inspect** lets you orbit and zoom; touching the screen never moves the camera. **Flat view** shows both screens large and flat — for small phones, accessibility, or devices without WebGL.

## Tests

```bash
npm test           # 190+ unit tests: codec, protocol fuzzing, hub, OS logic, accessory physics
npm run test:e2e   # Playwright, Chromium + WebKit, against the production build
```

The end-to-end suite drives real browsers: two users exchanging a drawing drawn with real pointer events (and comparing rendered pixels), simultaneous sends from three browsers, a full room turning away a 17th real browser, going offline and resuming the seat with missed messages replayed, room switching, malicious frames from a browser, and muting from the people panel.

## How it works

```
shared/   protocol types + validation, ink-bitmap codec, constants
server/   one Node process: static files + WebSocket hub (sessions → rooms A–D → 16 seats)
client/
  hardware/   procedural 3D consoles, accessories, camera rig (Three.js via React Three Fiber)
  screens/    two 256×192 canvases + hand-authored bitmap font
  os/         virtual console: power, sleep, input routing, boot/menu/settings apps
  apps/pictochat/   rooms, composer, keyboard, history, networking client
  input/      pointer→screen mapping, keyboard, gamepad
```

- [Architecture](docs/ARCHITECTURE.md) — data flow, message format, why WebSockets and one process
- [Networking](docs/NETWORKING.md) — ordering, de-duplication, resume, limits, safety, public-session plan
- [Performance](docs/PERFORMANCE.md) — measured load size, frame time, pen-to-ink and message latency
- [Case study](docs/CASE_STUDY.md) — the most interesting engineering problems
- [Parity matrix](docs/PARITY.md) · [Release status](docs/STATUS.md) · [Device checks](docs/DEVICE_CHECKLIST.md)

## Privacy and safety

- No accounts, no analytics. Your profile and console customisation live in your browser's local storage.
- Sessions are private. Anyone with the link or room code can try to join.
- The server keeps a short in-memory replay buffer so a dropped connection can catch up, then forgets. Drawings you explicitly save to Scrapbook stay in this browser and are never uploaded by the scrapbook.
- **Not end-to-end encrypted.** Traffic is protected by TLS when served over HTTPS, but the server can see messages.
- Mute and Report live in a small panel outside the console (the original had neither). Reports are logged on the server without IP addresses.

## Known limitations

- Software WebGL can be slow. Low reduces 3D rendering work, and Flat view offers larger screens without WebGL.
- Some PictoChat shortcuts and model-specific sounds are approximations. See the [parity matrix](docs/PARITY.md).
- Physical-device testing and production deployment remain open. See the [release status](docs/STATUS.md).

## Credits

Built as an independent engineering project. All 3D geometry, pixel glyphs, UI sprites, charms, stickers and sound effects are original and generated in code. Hardware dimensions and behaviour were taken from public instruction manuals and specifications; sources are cited in [the parity matrix](docs/PARITY.md).

## Licence

PictoChat is free software under the [GNU General Public License, version 3 or later](LICENSE). See [licences and attribution](docs/LICENSES.md) and the [melonDS corresponding source offer](client/public/cores/melonds/SOURCE.md).
