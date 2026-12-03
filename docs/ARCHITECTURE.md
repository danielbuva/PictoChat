# Architecture

PictoChat is a browser recreation of a handheld's picture-chat app with real-time
multiplayer. The design goal for the backend is to stay boring: **one Node
process, all state in memory, nothing persisted**, the same shape as the
original (a local radio chat that forgets everything when you close it).

```
 Browser (React + Three.js)                         Node process (server/)
 ┌──────────────────────────────┐                   ┌─────────────────────────────┐
 │ hardware/  3D console model  │                   │ main.ts  HTTP: static files │
 │ screens/   256×192 canvases  │   HTTPS (static)  │          /health            │
 │ os/        virtual console   │ ◀───────────────▶ │          /ws upgrade, limits│
 │ apps/pictochat/              │                   │                             │
 │   PictoChatApp  UI + composer│   WebSocket /ws   │ hub.ts   sessions → rooms   │
 │   net.ts (ChatNet) ──────────┼─────── JSON ─────▶│          → seats, seq,      │
 │   session.ts  invite code    │                   │          replay, resume     │
 └──────────────────────────────┘                   └─────────────────────────────┘
                 ▲                                                ▲
                 └──────────── shared/ (protocol, codec, constants) ┘
```

## Concerns

| Path | Responsibility |
| --- | --- |
| `shared/src/constants.ts` | Screen/compose geometry, palettes, capacities, rate limits |
| `shared/src/bitmap.ts` | Message bitmap, RLE + strict base64 codec |
| `shared/src/protocol.ts` | Client/server message types and **all** input validation (`parseClientMsg`) |
| `server/src/main.ts` | HTTP static server, `/health`, WebSocket upgrade, per-IP limits, keepalive, shutdown |
| `server/src/hub.ts` | Transport-agnostic chat state machine (unit-tested with a fake socket) |
| `server/src/ip.ts` | Client IP resolution behind proxies, per-IP connection counter |
| `client/src/apps/pictochat/net.ts` | `ChatNet`: reconnecting client, resume, retry, keepalive, local mute |
| `client/src/apps/pictochat/session.ts` | Invite code in the URL (`?s=CODE`), one `ChatNet` per page |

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

## Why plain WebSockets (and not a managed realtime service)

- **The workload is tiny and bursty**: a handful of rooms of ≤16 people
  exchanging a few-hundred-byte drawings every few seconds. One Node process
  handles thousands of such connections on a shared CPU.
- **Server-authoritative validation and ordering** are the core of the app
  (identical rendering, seq order, capacity 16, rate limits). With a managed
  pub/sub (Pusher, Ably, Supabase Realtime, Firebase) we'd still need a trusted
  server to validate and order, and we'd add a vendor, keys and per-message
  pricing.
- **Ephemeral by design**: no database, no accounts, nothing to back up or
  leak. A restart forgets everything, like turning the console off; clients
  reconnect and re-join their room automatically.
- **Portable**: the same container runs on Fly.io, Render, Railway, a VPS or a
  laptop. `ws` is the only runtime dependency.

The trade-off: state lives in one process, so the deployment must be exactly
one instance (horizontal scaling would need sticky routing by session code or
a shared bus such as Redis pub/sub; not needed at this scale).

## Deployment

- `Dockerfile`: multi-stage on `node:22-alpine`. Builds the client (Vite) and
  the server (esbuild bundle, `ws` external), then ships only `server/dist`,
  `client/dist` and `node_modules/ws`. Runs `node server/dist/main.js`, which
  serves the static client and `/ws` on `$PORT` (default 8080 in the image).
- `fly.toml`: one `shared-cpu-1x` / 256 MB machine, never auto-stopped,
  connection-based concurrency limits, `/health` check, `TRUST_PROXY=fly`.

```bash
docker build -t pictochat .
docker run --rm -p 8080:8080 pictochat     # http://localhost:8080
# Fly.io (not done automatically):
fly launch --no-deploy --copy-config && fly deploy && fly scale count 1
```

### Configuration (environment)

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | 8787 (8080 in Docker) | HTTP + WebSocket port |
| `STATIC_DIR` | `../../client/dist` from the server bundle | Built client |
| `TRUST_PROXY` | `none` | `fly` = use `Fly-Client-IP`; `N` = N trusted proxies, use the N-th `X-Forwarded-For` hop from the right. Headers are ignored otherwise (they are spoofable). |
| `MAX_CONN_PER_IP` | 12 | Concurrent sockets per client IP (loopback exempt) |
| `MAX_CONNECTIONS` | 5000 | Global socket cap |
| `MAX_SESSIONS` / `MAX_SEATS` | 2000 / 4000 | Global hub caps (`busy` error + close 1013 when reached) |
| `ALLOWED_ORIGINS` | same origin | Comma-separated HTTP(S) page origins allowed to open `/ws` when serving a separate frontend |
| `WS_CONNECT_URL` | same page host | Include the origin of this WebSocket URL in the browser's CSP. Set it when building the client with `VITE_WS_URL` pointing to a separate relay. |

The relay checks browser origins against the request host and HTTP scheme. Keep
the public `Host` when proxying `/ws`. With `TRUST_PROXY=fly`, the relay reads
`Fly-Forwarded-Proto`. For other trusted proxies, use numeric `TRUST_PROXY` and
replace `X-Forwarded-Proto` with a single `http` or `https` value at the proxy.
The local Vite HTTP proxy preserves the host and works with the default policy.
Native clients without an Origin header can run local benchmarks under the
default policy. With an explicit allowlist, including for a dedicated relay,
each client must supply an allowed origin. [Fly Proxy request headers](https://docs.fly.io/networking/request-headers) · [Fly proxy header guidance](https://community.fly.io/t/are-both-sides-of-reverse-proxy-configured-to-handle-x-forwarded-headers/18314/3)

### Offline builds and security headers

The production build emits a same-origin service worker at `/service-worker.js`
and a web app manifest. Installation needs HTTPS or a browser-trusted loopback
origin. The app registers the worker once the flat view or final 3D console is
ready. The worker installs the document, hashed shell assets, manifest and
icons as one release. It warms the displayed model's final geometry and scene
dependencies after rendering, and the selected melonDS build after launching
a game. Flat view warms neither feature. Game files, saves, chat traffic and
invite query strings do not enter Cache Storage. Internet chat needs a live relay.

The worker serves the document from its own release cache. Its shell and mutable
public assets are checked against build-time integrity hashes. The next release
waits while tabs use the previous worker. The page shows an update notice with
instructions to close each PictoChat tab or installed app window and reopen it.
Activation drops the previous release's Cache Storage. Include the full client
build in every deploy and rollback. Keep previous hashed assets available during
rollouts where the host supports it, so old open tabs can still open newly needed
features. The worker and HTML revalidate, while hashed assets remain immutable.

The Node server derives its Content Security Policy's preload hash at startup
from the exact built `index.html` and narrows WebSocket connections to the page
host and any configured relay. The policy permits WebAssembly compilation and
uses an external same-origin AudioWorklet script. Keep these headers on the
document when moving static hosting to a different service, including the CSP
hash for that build, the no-sniff and anti-framing headers, and the same-origin
referrer policy.

### Cost

At hobby scale this is the cheapest possible shape: one small always-on VM.
On Fly.io a `shared-cpu-1x` with 256 MB is a few US dollars per month;
bandwidth is negligible (a busy room moving one 500-byte drawing per second to
16 members is ~30 MB/hour). The static client (~1–2 MB, cached immutably) is
the main egress cost; putting a CDN in front of the static files is optional.
Memory is bounded by the caps above: each room keeps at most 64 replay
messages (worst case ~48 KB each, typically < 1 KB).
