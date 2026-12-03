# Public chat moderation

This backend runs independently of the private invitation relay. It recognizes
only `public:lobby` and `public:sketch`. Each has 16 leased places and at most
64 recent drawings. A deployment starts with empty public discovery. Opening it
requires both `PICTOCHAT_PUBLIC_ROOMS=true` and the internal
`moderation:setEnabled` mutation. Disabling via that mutation takes effect for
discovery, admission, delivery, replay and reporting.

## Relay interface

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
| `/public-relay/enroll` | `credential, cohort`. Register a capability and return `{guestId}`. Repeating enrollment with the same credential returns the same guest. |
| `/public-relay/join` | `credential, lease, room, cohort, rulesVersion, nickname, color`. Open or replace a room lease and return `{guestId,nickname,color}`. The relay creates the UUIDv4 `lease` after clear identification of the public room and explicit acceptance of the published rules version. |
| `/public-relay/heartbeat` | `credential, lease`. Renew the active two-minute lease. Attempt at least every minute while the socket is active. |
| `/public-relay/leave` | `credential, lease`. Release this lease. An older connection cannot release a replacement. |
| `/public-relay/drawing` | `credential, lease, eventId, drawing: {w,h,data}`. Generate an event UUIDv4 server-side and reuse it for retries. Wait for `{drawingId,author,audience,duplicate}` before delivering. Deliver to active sockets for the allowed guest IDs and room only. A duplicate acknowledges an earlier operation. Include `drawingId` and the author’s `guestId` in delivered events for later reporting. |
| `/public-relay/replay` | `credential, lease`. Return ordered recent `{drawingId,author,drawing}` entries for the active guest, applying the original audience and current moderation and preference rules. |

Public discovery is `publicRooms:discover`. The browser can submit
`publicRooms:report` with its own credential and lease, the target guest, a
reason, and optionally a drawing ID. Drawing reports require the reporting
guest to have belonged to the original audience, and member-only reports
require both guests to occupy the same room at the time of reporting. Use
`publicRooms:preferences` and `publicRooms:setPreference` for the holder’s
own preferences. A mute suppresses drawings in one direction. A block
suppresses drawings in both directions in all public rooms. Use explicit
boolean values when retrying an update.

A relay integration must also reconcile visible drawings when a case goes on
hold or preferences change, including after reconnecting. It can use a fresh
authorized replay snapshot before replaying any buffered drawing. Treat
unavailable or rejected moderation responses as a failed public operation.
Private invitation sessions continue to use their existing transport.

## Review and retention

Three different guests from three different relay cohorts reporting an author
in the same room within 15 minutes put the author’s drawings on hold there.
A case accepts one report per guest and up to 16 reports. The internal
`moderation:queue` provides bounded pages by status, and
`moderation:evidence` returns the reports and any reported drawing. Review
with `moderation:review`. Restore releases the hold. Suspend revokes the
current lease and stops that guest credential from joining or sending for at
least 24 hours. Backend operations are internal and intended to be called
through an authorized operator connection.

Unreported drawings expire after five minutes or when evicted from the room
buffer. The relay must handle expired drawing IDs in its reporting UI. Cases
and evidence expire 30 days after a case opens. Guest credentials and their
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

Keep public rooms disabled until the public relay and client paths enforce
these controls, the published terms and age policy match the launch settings,
the owner grants and tests a scoped queue operator role, and the operator
verifies alerting, retention, backup, and restore. A guest suspension is only
credential-scoped. A broader operator ban capability and verified relay abuse
controls are needed before opening to strangers.
