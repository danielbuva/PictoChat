# Networking

The browser and relay use `shared/src/protocol.ts` for message types and validation. The Durable Object applies the shared state machine in `shared/relay/hub.ts`. The browser connection lives in `client/src/apps/picturechat/net.ts`.

## Model

```
session (invite code from ?s=CODE)
 ├─ room A ─ up to 16 seats ─ seq counter ─ 64-message replay ring
 ├─ room B
 ├─ room C
 └─ room D
 + lobby: seats in the session that are not in a room (they see room counts)
```

A **seat** is one member: server-assigned `id`, nickname, colour, a secret
`resume` token, and the room it is in. A seat outlives its socket for
`RESUME_GRACE_MS` (15 s).

## Private invitations

The invite panel shares a selected room by link, QR code or typed code. For a
session `ABC234`, a Room B link ends in `?s=ABC234&r=B` and its typed code is
`ABC234:B`. New codes contain 80 bits of randomness. The QR code is generated in the browser from that same link.
Opening the link shows an explicit Join button before PictureChat connects.
A joining guest can cancel while the console waits for its connection, and a
full room leaves the guest in the lobby with an explanation. A legacy link
with only `?s=ABC234` still opens the handheld in that private session. A
typed bare session code opens its room picker. Neither path requires an account.

## Connection lifecycle

1. The Worker routes `/ws?room=CODE` to the invitation's Durable Object. The client sends `hello {v, session, nickname, color, resume?}` with the same code.
   Sockets that don't say hello within 10 s are closed (4001).
2. Server answers `welcome {you, resume, counts, room}`. If `resume` matches a
   live seat in the same session, the client gets that seat back (same id,
   same room) and nobody else sees a leave/join.
3. Client stores the resume token in `sessionStorage` (per tab, per session).
4. `join {room, since?}` → `joined {members, seq}` or `full`. Joining the room
   you are already in with `since` replays buffered messages newer than both
   the cursor and the sequence at which the seat entered the room. A replacement
   socket starts receiving live messages after its replay finishes.
5. On disconnect the seat waits 15 s; then it is evicted (`member_leave`,
   `counts`). A room with no remaining seats releases its replay history. A
   session with no seats left is deleted.
6. Console power-off sends `leave` when connected, closes the connection and
   clears its resume token. If disconnected, normal grace expiry frees the
   seat. Reopening PictureChat starts a fresh connection.

### Client resilience (`ChatNet`)

- **Backoff**: exponential from 400 ms to 10 s with 50–100 % jitter, reset
  only after a successful `welcome`. A server that accepts and immediately
  closes (limits) doesn't cause a tight loop.
- **Handshake deadline**: if `welcome` hasn't arrived after five seconds, the
  client replaces the stalled socket. Tapping a room during connection keeps
  the most recent choice until the handshake succeeds. Leaving the picker
  clears that choice.
- **Keepalive**: the client pings every 15 s; if *nothing* arrives within 6 s
  the socket is presumed dead and replaced. Browsers can keep a dead TCP
  connection "open" for minutes after mobile backgrounding or a Wi-Fi switch.
  The Worker negotiates fixed `pc-ping` / `pc-pong` messages so the object can sleep.
- **Wake-up**: on `online`, `pageshow` and `visibilitychange → visible` the
  client probes immediately (3 s timeout) or, if disconnected, skips the
  backoff and reconnects at once. On `offline` it probes so the UI reflects
  the drop quickly.
- **Resume**: on `welcome` with the same token and the same room, it sends
  `join {since: lastSeq}` and the replay fills the gap. If the seat was lost,
  it re-joins the wanted room as a new member. If the user left or switched
  rooms while offline, that intent wins.
- **Pending sends** are bound to the room they were composed in and wait for
  its `joined` acknowledgement before sending. Switching rooms holds that
  room's queued drawings until you return. Leaving to the lobby clears the
  queue. The client paces sends to the server's six-per-ten-second window
  and retries rate-limited drawings after a cooldown. The server
  de-duplicates by message id per session (last 512 ids), so a retry from
  any seat gets the original `seq` without rebroadcasting the drawing.
- **Ordering / de-dup**: the client drops messages with `seq ≤ lastSeq` or an
  already-seen `(from, id)`. If the server's `seq` goes backwards (session
  recreated after a restart) the ordering state is reset.
- **Duplicated tab**: a duplicated tab copies `sessionStorage`, so both tabs
  present the same resume token. The newer one wins the seat; the older one is
  closed with 4000 `replaced`, drops its token and comes back as a new member
  instead of fighting over the seat forever.

## Limits and abuse protection

| Limit | Value | Behaviour |
| --- | --- | --- |
| Frame size | 64 KiB (`MAX_FRAME_BYTES`) | Close 1009 |
| Validation | `parseClientMsg` | Any invalid frame → `error bad_request`, counts as a strike |
| Strikes | 10 per connection | Close 1008 |
| Frame flood | 40 burst, 4/s refill (all frame types) | `error rate_limited` + strike |
| Messages | 6 per 10 s per seat | `error rate_limited` with the message id |
| Reports | 5 per minute per seat | `error rate_limited` |
| Room capacity | 16 | `full` |
| Replay history | 64 messages per room and a 16 MiB estimate per invitation (`MAX_REPLAY_BYTES`) | Oldest buffered drawings evicted |
| Seats per session | 96 | `error busy`, close 1013 |
| Open sockets per invitation | 128 | New upgrades receive 503 |
| Upgrade attempts per IP and device | 120 and 30 per minute respectively, per location | HTTP 429 |

Validation highlights: strict base64 (no stray `=`, no non-zero pad bits),
full RLE decode against `w×h` with ink indices ≤ 15, fixed width 228, height
a multiple of 16 up to 80. Nicknames are NFC-normalised, stripped of control,
format (zero-width, bidi overrides/isolates, BOM, tags), private-use and
line-separator characters, capped at two stacked combining marks, whitespace
collapsed, 1–10 code points. Validated objects are rebuilt from whitelisted
fields, so keys such as `__proto__` never travel further.

The Worker uses Cloudflare's connection IP for the network limiter. The browser keeps a separate random device ID for the second limiter. The device erase flow clears it. The test environment allows synthetic load on loopback. [Deployment limits](DEPLOYMENT.md#architecture)

## Safety features

- **Mute and block**: The browser creates a random credential for each invite
  when PictureChat connects. The relay derives a separate alias for that invite
  and gives it to participants alongside the existing seat ID. A mute hides
  new drawings on the viewer's browser. A block prevents drawings in both
  directions, including reconnect replay. Both apply in rooms A–D and can be
  reversed in People. Previously received copies and room presence can remain.
  Each browser keeps credentials and preferences for up to 64 invites, with up
  to 64 mutes and 64 blocks per invite. A device erase clears these records.
  Old clients and browsers without available storage can still mute by seat.
  A participant who starts with fresh site data has a different identity.
- The relay stores active block preferences with that invitation's durable state, discards them when the associated seats expire, and receives saved
  blocks again during the next handshake. A bounded exclusion accompanies a
  drawing in the existing replay ring when needed. The room and total replay
  caps and report retention stay the same. Private safety records are excluded
  from device backups and never sent to Convex.
- **Report**: `ChatNet.report(memberId, seq?)` sends
  `{t:"report", member, seq?}`. A member-only report looks up the member in
  the session. A drawing report matches the sequence and author of a drawing
  the relay sent to the reporter during their current room membership. Reports
  can still refer to an earlier drawing after the reporter blocks the author.
  Both are rate-limited and write one structured line to Workers Logs:
  `[report] {"at":…,"session":"report:<opaque reference>","room":0,"reported":"<id>","nickname":"…","seq":17,"reporter":"<id>"}`.
  The session reference groups reports for the lifetime of the invitation's active state, including hibernation. Report metadata excludes the join code, resume and safety
  credentials, IP address and drawing data.
  The reporter gets `{t:"reported", member}`.

## Private vs public sessions

A private invite code opens a room on `/ws` for people who have the code or
link. Recent private drawing replay lives in the invitation's Durable Object. The private room
list and reports use the invitation session described above.

Public discovery and `/ws/public` use Convex for short-lived drawings, guest
leases, persistent cross-room mute and block preferences, and report
evidence. The client requires explicit consent to the linked community
rules before opening a public socket. The server accepts only the distinct
`public:lobby` and `public:sketch` IDs. Guests can report a member or drawing,
reverse a mute or block, and delete their public guest data.

Three independent guests from three relay network cohorts reporting the
same author within one room trigger a hold. Convex exposes a private queue,
evidence, restore and suspension operations for authorized operators. The
relay clears public drawings and closes its public connections if the safety
check becomes unavailable. Private invitations continue through their own path.
[Public relay and moderation details](../convex/README.md#review-and-retention)

The gates start closed. Hosted activation still requires a private safety
contact, the age and content policy, an assigned operator with working
alerts and review access, trusted proxy verification, capacity measurement,
and deployment and recovery checks. A guest suspension follows its
credential. Operators can also pause new enrollment on a suspended guest's
trusted keyed network cohort for up to 15 minutes and reverse the pause.
Existing guests on the same network keep their own access. Hosted proxy and
abuse verification remains open.
[Owner launch checks](OWNER_ACTIONS.md#hosting-and-public-moderation)
