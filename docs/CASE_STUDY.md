# Case study: rebuilding a picture-chat handheld for the browser

The goal was a recreation people would recognise in their hands, not a chat app with retro styling: a 3D handheld you open and power on, with system software and a picture-chat app that behave like the originals, and real people on the other end. These are the problems that turned out to be interesting.

## 1. Drawing on a screen that is itself a 3D object

The bottom screen is a 256×192 canvas used as a texture on a mesh in a scene the user can orbit. Three things had to be true at once: the stylus lands on the exact logical pixel under it at any camera angle, strokes never break up, and touching the screen never rotates the camera.

- **Input ordering.** OrbitControls listens for `pointerdown` on the canvas. R3F's event system can't stop a DOM listener that already ran, so the touch bridge registers a *capture-phase* listener on the same canvas. If the ray hits the touch screen first (nothing occluding it), it calls `stopImmediatePropagation()`, takes pointer capture and starts a touch; the camera never sees the event. Anything else falls through to orbiting.
- **Plane, not mesh.** `pointerdown` raycasts the mesh, but subsequent moves intersect the screen's *infinite plane* and convert to local coordinates. A stroke that slides past the bezel keeps tracking instead of stopping dead, exactly like a stylus leaving the edge of real glass.
- **No gaps.** Moves use `getCoalescedEvents()` so a fast flick yields every sampled point, and the composer joins consecutive samples with Bresenham lines in bitmap space. Stroke continuity no longer depends on frame rate or event rate.
- **Cancellation is not release.** A code review found that closing the lid mid-stroke synthesised a release at (-1, -1), drawing a line across the box to the corner. Touch now has a distinct `cancel` phase that discards the in-progress stroke or button press.

Pixel crispness comes from nearest-neighbour magnification on the texture (mipmapped minification keeps distant views from shimmering), with a separate additive glass layer for reflections so the pixels themselves are never filtered.

## 2. A message that looks identical everywhere

The original sends pictures, not text, so a message is a picture here too: a 228×80 bitmap with one byte per pixel holding an *ink index* (paper, black, or one of 14 rainbow-pen colours). Typed characters are rasterised into the bitmap by a hand-authored bitmap font at compose time, which is also how the original behaves: you can erase half a letter.

Consequences:

- **Determinism.** Receivers only decode and blit. No fonts, sub-pixel layout or colour management differ between browsers, so a drawing is byte-identical on every client, and the e2e suite asserts the *rendered pixels* match between two browsers.
- **Size.** Run-length encoding then base64 makes typical drawings a few hundred bytes (an empty line is 40 bytes; a scribble ~1 KB; the adversarial checkerboard ~48 KB, still under the frame limit).
- **Validation is total.** The server fully decodes every message (strict base64 with a single canonical encoding, exact RLE length, palette bounds) before accepting it. A message that passes validation is guaranteed to render on every client.

## 3. Ordering, resume and the bugs hiding in "reconnect"

The server is deliberately boring: one Node process, all state in memory. Each session has four rooms; each room has a sequence counter and a small replay ring. Clients render only what the server echoes, so everyone sees one order.

The hard part was everything around a dropped connection, and most of it was found by an independent review that reproduced each bug before it was fixed:

- **Replay before live.** On resume, the server attached the new socket before replaying missed messages, so a live message could arrive first, advance the client's cursor, and make the replayed one look stale and get dropped. Replay now completes before live delivery resumes.
- **Messages bound to their room.** A drawing queued while offline, followed by switching rooms, was delivered to the *new* room. Pending sends now carry their room and flush only after that room's join is acknowledged.
- **Retries that respect the rate limit.** Reconnecting with seven queued drawings sent them all at once; the seventh was rate-limited and silently discarded. Retries are now paced and a rejected drawing stays queued.
- **Replay floor.** A seat's replay is bounded by when it joined, so a newcomer can't ask for history from before they arrived.
- **Duplicate tabs.** A duplicated tab copies `sessionStorage`, so both tabs claimed the same seat and kept evicting each other. The replaced tab now drops its resume token and rejoins as a new member.

## 4. Hardware without downloaded models

The repository started with one unlicensed GLB of three static meshes, nothing that could move. Every console is instead built in code from real dimensions (DS Lite closed: 133 × 73.9 × 21.5 mm): rounded shell halves from extruded profiles, hinge knuckles, domed buttons with engraved letters, sliders, LEDs, a stylus that slides out. That buys things a downloaded mesh can't: every part is its own object with its own animation, colour variants are a material change, and there is no licensing risk.

Each model implements one contract (`ConsoleModelProps`) and exposes its bottom screen as a plane the touch bridge can map, so swapping a DS Lite for a DSi XL mid-conversation changes geometry and controls but not the OS, the chat connection, or the user's settings.

## 5. Charms that hang

Charms are real objects on cords. Each cord is a short position-based chain (8 links) integrated with fixed substeps, distance constraints, damping, and cheap collision: links are pushed out of rounded-box approximations of both shell halves (the lid's box follows the hinge angle) and kept above the table. Cords live in world space, so opening the lid, swapping models, or "handling" the console in inspect mode makes them swing. Unit tests run the solver for 10,000 steps under large impulses and assert no NaNs, no constraint drift and no tunnelling. With three charms and a strap the physics costs about 0.04 ms per frame.

## 6. Keeping modern safety off the retro screen

The original had no mute or report. Rather than invent UI for the virtual screens, those controls live in a small panel in the page around the console. It observes the existing connection and never opens one itself (an e2e test asserts no connection exists before PictureChat is launched). Muting is local to the device; reports are logged server-side without IP addresses. Public rooms stay disabled until moderation tooling exists ([plan](NETWORKING.md)).

## 7. How it was built

The project was developed by a lead agent coordinating parallel agents, each owning a disjoint set of files: hardware, PictureChat parity, system software, networking, then console models, charms, performance, and an independent read-only reviewer at high reasoning effort. Two rules kept this from turning into merge chaos: file ownership was explicit in every brief, and nothing was committed until the lead re-ran the full typecheck, unit and two-engine browser suite and inspected screenshots of the WebGL scene. Several agents could not launch browsers in their sandboxes; their visual work was verified by the lead before merging.
