# Architecture

DualScreen Space is a browser-based virtual handheld with private PictureChat rooms
and local games. Cloudflare serves the browser package and routes private sockets to
one SQLite-backed Durable Object per invitation. The same Hub sends drawings and
preserves seats, ordering and brief reconnect replay within that invitation.
Cloudflare can evict an idle object while its sockets stay connected. Convex
backs the deferred public-room and hosted-feedback integrations. [Release checklist](STATUS.md#infrastructure-and-gates)

## Concerns

| Path | Responsibility |
| --- | --- |
| `shared/src/constants.ts` | Screen/compose geometry, palettes, capacities, rate limits |
| `shared/src/bitmap.ts` | Message bitmap, RLE + strict base64 codec |
| `shared/src/protocol.ts` | Client/server message types and **all** input validation (`parseClientMsg`) |
| `worker/src/index.ts` | WebSocket upgrade and origin, network and device limits |
| `worker/src/PrivateRoom.ts` | Hibernatable sockets, SQLite replay and alarms |
| `shared/relay/hub.ts` | Transport-neutral chat state machine |
| `client/src/apps/picturechat/net.ts` | `ChatNet`: reconnecting client, resume, retry, keepalive, local mute |
| `client/src/apps/picturechat/session.ts` | Invite code in the URL (`?s=CODE`), one `ChatNet` per page |

## Data flow: sending a drawing

1. The composer holds a 228×80 bitmap, **one byte per pixel**, each byte an
   *ink index* (0 = paper, 1 = black pen, 2–15 = rainbow pen colours). It is
   trimmed to whole 16 px lines (`trimToLines`).
2. The pixels are run-length encoded as `(run 1..255, ink)` byte pairs and
   base64-encoded: `data = base64(RLE(px))`. A typical drawing is a few
   hundred bytes; the worst case (alternating pixels) is ~48 KB, under the
   64 KB frame limit.
3. `ChatNet.send` puts `{t:"send", id, w, h, data}` in a pending map (keyed by
   a random client id) and writes it to the socket.
4. The server validates the frame *completely* (`parseClientMsg`: dimensions,
   strict base64, full RLE decode with palette bounds), applies the rate
   limit, assigns the next per-room `seq`, stores it in a 64-message replay
   ring and broadcasts `{t:"message", msg}` to everyone in the room
   **including the sender**, then sends `{t:"ack"}`.
5. Clients render only what the server echoes, so every client shows one
   canonical order. The sender's pending entry is cleared by the ack; if the
   connection drops first, the pending send is retried after reconnect and the
   server de-duplicates it by id.

### Message format

```jsonc
// client -> server
{ "t": "send", "id": "9f2c…", "w": 228, "h": 32, "data": "/wD/AOcAAQ…" }
// server -> room
{ "t": "message", "msg": { "seq": 17, "room": 0, "id": "9f2c…",
  "from": { "id": "cLhw3vfeUQXH", "nickname": "Dani", "color": 3 },
  "w": 228, "h": 32, "data": "/wD/AOcAAQ…", "ts": 1764547200000 } }
```

The full list of message types is in `shared/src/protocol.ts`; the networking
behaviour (resume, keepalive, limits) is in [NETWORKING.md](NETWORKING.md).

### Why rendering is identical on every client

- Messages carry **palette indices, not colours or vector strokes**. There is
  nothing to interpolate, anti-alias or re-rasterise: each client draws exactly
  `w×h` known pixels with the same fixed palette (`INK_COLORS`).
- The server rejects any payload that does not decode to exactly `w×h` pixels
  with indices in range, and base64 decoding is strict (one valid encoding per
  byte string), so a client can never receive something another client would
  interpret differently.
- The 256×192 screens are canvases at native resolution, scaled with
  nearest-neighbour filtering. Name tags use the bundled bitmap font, never a
  system font.
- Ordering is the server's `seq`, not local clocks.

## Realtime transport decision

Keep the WebSocket relay for live drawings and private-room presence. This keeps
private chat replay in the invitation's Durable Object and leaves Convex function
and database quotas available for the deferred services. The relay already validates drawings, enforces room capacity and
rate limits, and resumes a seat during a brief disconnect.

The matched Dec 3, 2026 loopback run sent the same 688-byte encoded drawing
through the previous Node relay and an anonymous local Convex mutation with a reactive
query. Latencies are in milliseconds.

| Profile | Relay peer p50 / p95 | Convex peer p50 / p95 | Relay fanout p50 / p95 | Convex fanout p50 / p95 |
| --- | ---: | ---: | ---: | ---: |
| 1 room, 2 clients, 24 drawings | 1.048 / 1.739 | 6.651 / 16.757 | 1.048 / 1.820 | 6.721 / 16.757 |
| 50 rooms, 200 clients, 300 drawings | 0.302 / 0.563 | 8.692 / 13.169 | 0.321 / 0.569 | 8.715 / 13.297 |

Both delivered all 1,200 expected copies in the many-room profile and passed
concurrent ordering, retry deduplication and a short reconnect replay. At that
traffic rate, the Convex scheme could consume the Free plan's shared monthly
function allowance in about 2.8 hours. The relay delivered faster on loopback
and avoids using that allowance for draws. Production internet p95 and hosted
Convex performance remain unverified. [Probe methodology, limitations and quota arithmetic](TRANSPORT_PROBE.md)

The current Workers relay routes each invitation to its own object. Inside the
invitation, the Hub preserves the private rooms A through H, per-room ordering and
the 16-member cap. Deployment and load evidence are in the Cloudflare runbook.
[Deployment](DEPLOYMENT.md#architecture)

### Offline builds and security headers

The production build emits a same-origin service worker at `/service-worker.js`
and a web app manifest. Installation needs HTTPS or a browser-trusted loopback
origin. The app registers the worker once the flat view or final 3D console is
ready. The worker installs the document, hashed shell assets, manifest and
icons as one release. It warms the displayed model's selected detail and scene
dependencies after rendering, and the selected melonDS build after launching
a game. Flat view warms neither feature. Game files, saves, chat traffic and
invite query strings do not enter Cache Storage. Internet chat needs a live relay.

The worker serves the document from its own release cache. Its shell and mutable
public assets are checked against build-time integrity hashes. An update installs
matching assets for the console details and emulator cores it finds fully cached
by the previous release during installation. If an asset fails to load, the
previous release stays active.
The next release waits while tabs use the previous worker. The page shows an
update notice with instructions to close each DualScreen Space tab or installed app
window and reopen it.
Activation drops the previous release's Cache Storage. Include the full client
build in every deploy and rollback. Keep previous hashed assets available during
rollouts where the host supports it, so old open tabs can still open newly needed
features. The worker and HTML revalidate, while hashed assets remain immutable.

The client build generates Content Security Policy from the exact inline preload
script and emits Cloudflare static headers. Same-origin WebSocket, AudioWorklet
and WebAssembly compilation remain available. The asset route marks immutable
hashes cacheable and the HTML and worker revalidatable. [Headers and versioning](DEPLOYMENT.md#architecture)
