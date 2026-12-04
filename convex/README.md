# Public chat moderation

Convex holds moderation state for the independent public-room relay. The
Cloudflare Worker and its `PublicRooms` Durable Object handle browser
admission and delivery. Private invitations continue to use their own
relay. The public feature is closed by default. Follow the
[public-room runbook](../docs/PUBLIC_ROOMS.md) for launch, mail, queue actions
and emergency closure.

## Relay interface

The Worker serves discovery at `GET /api/public-rooms`, upgrades at
`/ws/public`, and accepts same-origin guest erasure and appeals via
`POST /api/public-rooms/delete` and `POST /api/public-rooms/appeal`. The Worker
checks browser origin, verifies Turnstile before requesting a lease, and
derives network cohorts with a separate keyed HMAC. Convex receives the
pseudonymous cohort and whether it came from known edge metadata. It
does not receive raw network addresses or Turnstile tokens.

A public WebSocket starts with
`{t:"hello",v:1,room,nickname,color,rulesVersion,ageConfirmed:true,turnstileToken,credential?}`.
The two allowed rooms are `public:lobby` and `public:sketch`. A credential is
a server-generated public guest capability. A successful join returns a new
lease and preferences. A reconnect or room switch needs a new challenge and
new lease. Live drawings are available only to the recipient leases in the
original audience. The relay discards the local view when the socket closes.

Drawings use `{t:"send",id,w,h,data}` and keyboard text uses
`{t:"text",id,text}`. A text message includes a blank ink payload internally so
it can use the same ordering, visibility and retention path as a drawing.
The relay derives a stable event ID and acknowledges a successful recording.
The server issues authoritative snapshots after moderation and preference
changes. `{t:"ping"}` gets an automatic pong while the object is hibernating.

The relay sends bounded POST requests to `/public-relay/<operation>` on the
Convex HTTP Actions origin and authenticates with `PICTOCHAT_RELAY_SECRET`.
The browser never receives that secret. The internal operations cover
enrollment, leases, visibility, sending, replay, reports, safety preferences,
appeals and guest deletion. The relay authenticates the guest credential
and adds the current lease before forwarding a report. For email, the Worker
claims a due batch and acknowledges it after the restricted binding accepts
the message. The email contains a count and the queue location.

## Retention and recovery

Unreported live content expires after five minutes or earlier on eviction
from the 64-drawing room buffer. Guest credentials and outgoing preferences
expire after 90 days without joining. Ordinary review cases expire after
30 days. Serious evidence awaiting review and preserved evidence do not
expire automatically. Use the owner-only internal queue and audit actions
for access and decisions. Verify the provider's operator and backup controls
before launch. [Privacy notice](../client/public/legal/privacy.html#public-rooms)

Erasure revokes the selected public guest credential, closes its active lease
and clears its live content and preferences. Pseudonymous records may remain
for the applicable moderation window, an active ban or evidence preservation.
Repeat erasure requests are safe. When restoring an older snapshot, keep the
destination fenced and replay recorded erasures before opening access.
[Convex recovery](../docs/CONVEX_RECOVERY.md)

## Local verification

Use Node 22 or later. Install the locked dependencies and Playwright
Chromium and WebKit, then run the disposable fixture. It builds the opt-in
client and exercises Workerd alongside anonymous Convex on loopback.

```sh
npm ci
npx playwright install chromium webkit
node scripts/test-public-browser.mjs
```

For a cached native backend, pass `--local-backend-version=VERSION` to
restrict the Convex CLI verification to loopback. The main CI build keeps
public admission closed. Browser fixtures intercept Turnstile and the local
relay accepts the fixture token only with the documented local test provider
configuration. The hosted preview verifies actual Turnstile and operator mail.
