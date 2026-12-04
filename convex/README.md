# Public chat moderation

This backend runs independently of the private invitation relay. It recognizes
only `public:lobby` and `public:sketch`. Each has 16 leased places and at most
64 recent drawings. A deployment starts with empty public discovery. Opening it
requires both `PICTOCHAT_PUBLIC_ROOMS=true` and the internal
`moderation:setEnabled` mutation. Disabling via that mutation takes effect for
discovery, admission, delivery, replay and reporting.

## Relay interface

The Node relay exposes public chat on `/ws/public`. Enable it with
`PICTOCHAT_PUBLIC_RELAY=true`, `CONVEX_SITE_URL`, `PICTOCHAT_RELAY_SECRET`,
and a separate random 32-byte `PICTOCHAT_COHORT_KEY` encoded in lowercase hex.
Build an opt-in browser candidate with `VITE_PUBLIC_ROOMS=true npm run build`.
The HUD shows Public rooms only when the same-origin `/api/public-rooms`
endpoint returns enabled rooms. The panel then loads on demand and requires
explicit acceptance of the linked, published rules before opening a socket.
Run one active relay instance for public fan-out. Public upgrades require a
permitted browser origin. Configure `TRUST_PROXY` only for the actual trusted
proxy path. The relay derives cohorts from the peer IPv4 address or IPv6 /64.
Private invitations use `/ws`.

The first WebSocket frame is `{t:"hello",v:1,room,nickname,color,rulesVersion,credential?}`.
Omit `credential` to obtain a server-generated capability. Reuse the
credential returned in `welcome` to reconnect. `welcome` also returns the
room, member, lease and saved preferences. The browser remembers only the
public credential between visits. A replacement connection receives a new
lease and a fresh authorized snapshot. The `presence` event carries the
current member list for that public room.

Send drawings as `{t:"send",id,w,h,data}` using the shared drawing format
and a client-generated id. The relay serializes delivery inside each room
and derives a stable event id for retries. Wait for `{t:"ack",id,drawingId}`
before sending another drawing. A `busy` error can be retried. The recipient
receives `{t:"drawing",drawingId,author,drawing,expiresAt}`. Apply `snapshot`
as a replacement for the visible drawing list and `remove` to the specified
`drawingIds`. After any connection loss, clear the public drawing list until
the next authorized snapshot. Closing the socket or `{t:"leave"}` releases
the lease. Errors carry a `code` and may include the drawing id supplied by
the client.

The browser sends `preference` and `report` frames with a request ID and
target guest ID. Reports include a listed reason and, when reporting a
drawing, its ID. Preference updates send explicit mute and block booleans.
The relay attaches the current authenticated lease before forwarding reports,
and attaches the credential before forwarding preference updates. The browser
waits for `preference_ack` or `report_ack` before showing success.

Send JSON over HTTPS to the Convex HTTP actions origin
(`CONVEX_SITE_URL`). Send `Authorization: Bearer <PICTOCHAT_RELAY_SECRET>` on
all requests. The deployment and relay share a randomly generated 32-byte
secret encoded as 64 lowercase hexadecimal characters. Keep the secret in
server environment settings.

A first visit creates a cryptographically random 32-byte guest credential
encoded as 64 lowercase hexadecimal characters. Keep it separate from private
invite and reconnect codes. The client needs the credential to manage its own
preferences and submit reports. The relay must protect it throughout admission
and heartbeat handling. Convex stores its SHA-256 digest. A returned `guestId`
identifies the guest to moderation and delivery. Knowing it grants no
permissions.

The relay derives `cohort`, a keyed SHA-256 HMAC of a trusted network bucket,
with a dedicated key held only by the relay. Supply the lowercase hexadecimal
digest. Keep the cohort derivation stable within the report window and derive
it from trusted connection metadata. Shared networks count as one source
toward an automatic hold. Given the limits of network and guest identity, the
operator still needs abuse monitoring. Neither raw addresses nor network
headers belong in Convex.

| POST path | Body and behavior |
| --- | --- |
| `/public-relay/enroll` | `credential, cohort, cohortKnown`. Register a capability and return `{guestId}`. Repeating enrollment with the same credential returns the same guest. |
| `/public-relay/join` | `credential, lease, room, cohort, cohortKnown, rulesVersion, nickname, color`. Open or replace a room lease and return `{guestId,nickname,color}`. The relay creates the UUIDv4 `lease` after clear identification of the public room and explicit acceptance of the published rules version. It sets `cohortKnown` only for a network grouping derived from valid connection metadata. |
| `/public-relay/heartbeat` | `credential, lease`. Renew the active two-minute lease. Attempt at least every minute while the socket is active. |
| `/public-relay/leave` | `credential, lease`. Release this lease. An older connection cannot release a replacement. |
| `/public-relay/drawing` | `credential, lease, eventId, drawing: {w,h,data}`. Derive the event UUIDv4 server-side and reuse it for retries. The response includes `drawingId`, `author`, `audience`, `duplicate`, `expiresAt` and, when applicable, `evictedId`. Deliver to active sockets for the allowed guest IDs and room only. A duplicate acknowledges an earlier operation. Include `drawingId` and the author’s `guestId` in delivered events for later reporting. |
| `/public-relay/replay` | `credential, lease`. Return ordered recent `{drawingId,author,drawing,expiresAt}` entries for the active guest, applying the original audience and current moderation and preference rules. |
| `/public-relay/visibility` | Empty object. Returns the current revision number when public rooms are enabled. Holds, decisions and preference changes invalidate the revision. |
| `/public-relay/discover` | Empty object. Returns the current rules version and the public rooms permitted by the deployment settings. |
| `/public-relay/preferences` | `credential`. Returns the holder’s saved mute and block preferences. |
| `/public-relay/preference` | `credential, targetGuestId, muted, blocked`. Sets explicit mute and block preferences for this holder. |
| `/public-relay/report` | `credential, lease, targetGuestId, reason, drawingId?`. Queues a validated report. |
| `/public-relay/erase` | `credential`. Erases this guest and returns their revoked guest ID to the relay so it can update connected peers. No room or lease is required. |

Public discovery is `publicRooms:discover`. The browser can submit
`publicRooms:report` with its own credential and lease, the target guest, a
reason, and optionally a drawing ID. Drawing reports require the reporting
guest to have belonged to the original audience, and member-only reports
require both guests to occupy the same room at the time of reporting. Use
`publicRooms:preferences` and `publicRooms:setPreference` for the holder’s
own preferences. A mute suppresses drawings in one direction. A block
suppresses drawings in both directions in all public rooms. Use explicit
boolean values when retrying an update.

The relay checks the visibility revision every eight seconds while users are
connected and replays authoritative snapshots after a change. The public
connection closes when the safety check is unavailable or the gate closes.
The browser applies replacement snapshots and removals and clears the
public drawing list when its socket closes. Hosted capacity should account
for the revision checks as well as the per-drawing writes and replay reads.

## Review and retention

Three different guests from three different relay cohorts reporting an author
in the same room within 15 minutes put the author’s drawings on hold there.
A case accepts one report per guest and up to 16 reports. The internal
`moderation:queue` provides bounded pages by status, and
`moderation:evidence` returns the reports and any reported drawing. Backend
operations are internal and intended for authorized operators.

### Operator actions

1. Read `moderation:queue` with `status: "open"` and bounded `paginationOpts`,
   then inspect a selected case with `moderation:evidence` and its `caseId`.
2. Use `moderation:review` with the `caseId` and `decision: "restore"` to
   release an open hold. `decision: "suspend"` revokes the guest's active
   public lease and prevents public admission and sending for 24 hours.
   Each case retains its own deadline. Connected guests receive the change
   during relay visibility reconciliation.
3. To reverse a suspension, call `moderation:reverseSuspension` with the
   `caseId` and `reason: "appeal_accepted"`, `"review_corrected"`, or `"other"`.
   The case records the original decision time and deadline and the reversal
   time and reason. Repeating the reversal preserves the first action.
   Other active suspensions still apply. The guest needs a fresh lease after
   a reversal. Erased credentials stay revoked. To locate an active sanction
   after its case evidence expires, query `moderation:activeSuspensions` with
   `after` set to the current epoch milliseconds and bounded `paginationOpts`.
4. To remove one drawing, use `moderation:removeDrawing` with the `caseId`
   and the `drawingId` from that case's evidence. This removes the drawing
   from delivery and replay during visibility reconciliation. The evidence
   records when it was removed and keeps its existing case expiry. The same
   event cannot be resent while its short removal record is retained.

### Temporary enrollment cooldown

Use `moderation:enrollmentCooldown` with a suspension's `caseId` to inspect
whether a cohort was available and see the cooldown and reversal timestamps.
`moderation:applyEnrollmentCooldown` with that `caseId` pauses creation of new
guest credentials for the exact keyed network cohort for up to 15 minutes.
The cooldown also ends at the original suspension deadline if it is earlier.
Each suspension allows one activation. Ordinary eligibility checks continue
for credentials that already exist, including guests on shared networks.

Use `moderation:reverseEnrollmentCooldown` with the `caseId` and a reversal
reason to lift that cooldown early. The guest suspension or any other active
cooldown still applies. Reversing the suspension also ends its cooldown.
The operator needs a suspended guest who had an active lease with a known
network grouping when the decision was issued. A fallback proxy address
cannot establish that grouping. The system declines to apply a cooldown
without that evidence. Keep the relay's cohort key stable during its
observation and enforcement windows.

The system reuses the keyed network grouping from the lease and keeps it
only through the cooldown or suspension deadline, then removes it in the
retention job. Reversal removes the grouping immediately. The inspection
query returns audit dates and reason codes. Private chat and the guest's
device settings are outside this operation. A different network or another
valid existing credential can still admit a guest under the ordinary rules.

Select the intended deployment explicitly for each operator command. Record
who acted with the case ID in the operator's private audit log. The app
records the actions and timestamps. Per-operator attribution through the
hosted operator account is still a release check.

Unreported drawings expire after five minutes or when evicted from the room
buffer. The relay must handle expired drawing IDs in its reporting UI. Cases
and evidence expire 30 days after a case opens. A minimal suspension record
can outlive the evidence until its original deadline. Guest credentials and their
outgoing preferences expire after 90 days without a join. The retention job
runs every five minutes and processes capped batches. Backup retention needs
its own operator policy.

Drawings are limited to 8 KiB encoded and use the shared PictoChat decoding
rules. The report write budget is 12 per hour across the deployment with a
burst of 10, and each guest has separate enrollment, join, send, reporting
and preference limits. Convex Free includes 0.5 GB of database storage and
1 GB of monthly database I/O. The short replay lifetime bounds storage
occupancy. Per-drawing writes and replay requests still consume I/O. Validate
expected load and set deployment usage limits before enabling public rooms.
[Convex limits](https://docs.convex.dev/production/state/limits)

Keep public rooms disabled until the owner confirms the minimum age and
publishes the matching terms and a private safety contact, grants and tests a
scoped queue operator role, and verifies alerting, response expectations,
provider access-log retention, backup and restore. Hosted load, limits, abuse
verification and policy for other forms of ban evasion remain release gates.

## Public guest deletion

The browser sends its held guest credential as a bearer to the same-origin
`POST /api/public-rooms/delete`. Keep the dedicated Convex site URL, relay
secret and cohort key configured so erasure remains available while public
admission or discovery is closed. The relay rate limits the route and waits
for the current room operations before asking Convex to erase the guest.

Erasure revokes the room lease, deletes the public profile, recent live
drawings and owned mute and block settings, and removes the guest ID from
other live drawings' audience lists in the same transaction. The relay sends
removals to connected peers before acknowledging success. A retry confirms
when there is no longer a public guest for the credential. Pending drawing
and safety requests cannot write after the credential is revoked.

Bounded background batches remove other guests' preferences that referenced
the erased ID and remove the erased reporter's guest ID from reports they
filed. Reports about the erased guest immediately stop showing their nickname,
colour or drawing in operator tools. These fields and drawing references are
then purged from the stored reports. The pseudonymous subject ID, reporter
cohorts, reasons, timestamps and case decisions retain their original expiry,
30 days from case opening. A deleted guest under an active suspension keeps
only a credential digest and revocation details until the existing suspension
deadline. Network-based abuse counters do not identify an individual guest and
continue to expire or refill on their own schedule.

An app-wide delete flow can call `deletePublicGuest()` in
`client/src/publicRooms/guestData.ts` before clearing local storage. It clears
only the matching public credential after a confirmed server response and
reports whether the local clear succeeded. On a failed request, offer retry
or an explicitly separate device-only reset. This leaves the need to confirm
provider access-log retention, backup expiry and post-restore treatment of
prior deletions with the production operator.

The [Convex recovery runbook](../docs/CONVEX_RECOVERY.md) covers an older
snapshot that contains previously erased guests. During recovery, the
deployment fence blocks public guest access until operators replay the
verified erasure inventory and check the restored records.

## Local verification

The public browser CI job builds with public rooms enabled, checks its download
budgets, and runs the room and guest erasure suites in Chromium and WebKit.
To repeat that job locally with Node 22 on macOS or Linux, install the
Playwright browsers and run the fixture from the repository root.

```sh
npm ci
npx playwright install chromium webkit
node scripts/test-public-browser.mjs
```

On Linux, use `node scripts/test-public-browser.mjs --install-browsers`
to install the browsers and their system dependencies as part of the run.
The runner installs the locked dependencies in a disposable source copy,
starts an anonymous Convex database and the production relay on loopback
ports, and uses generated test credentials. It restarts the relay with a
fresh guest cohort per suite and engine and removes the temporary build
and database on exit. Failed traces stay in separate `test-results-public/`
directories.
The ordinary CI job builds with public rooms disabled and skips these tests.
[Convex Agent Mode](https://docs.convex.dev/cli/agent-mode)

From a disposable checkout, run `CONVEX_AGENT_MODE=anonymous npx convex dev --local-cloud-port 3220 --local-site-port 3221`.
In another terminal, run `npm run build -w server` followed by
`node scripts/smoke-public-relay.mjs`. The smoke test opens a local relay on
port 9008 by default. Set `PUBLIC_RELAY_SMOKE_PORT` if that port is occupied.
For alternate Convex loopback ports, set `PUBLIC_RELAY_SMOKE_CONVEX_PORT`
and `PUBLIC_RELAY_SMOKE_SITE_PORT` to match the disposable deployment.
It uses generated credentials and fake ink, and clears the temporary
local Convex settings after verifying delivery and moderation.

With a disposable public-enabled browser fixture running, run
`PUBLIC_BROWSER_E2E=1 PUBLIC_ERASURE_E2E=1 VITE_PUBLIC_ROOMS=true E2E_PORT=9010 npx playwright test tests/e2e/public-guest-data.spec.ts --workers=1`.
Use the fixture's port. The test verifies that peers lose the drawing and
presence after an actual erasure and that an unreachable server keeps the
credential until an explicit device-only reset.
