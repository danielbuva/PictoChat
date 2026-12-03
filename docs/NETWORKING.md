# Networking

Protocol types and validation: `shared/src/protocol.ts`. Server state machine:
`server/src/hub.ts`. Client: `client/src/apps/pictochat/net.ts`.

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
`ABC234:B`. The QR code is generated in the browser from that same link.
Opening the link shows an explicit Join button before PictoChat connects.
A joining guest can cancel while the console waits for its connection, and a
full room leaves the guest in the lobby with an explanation. A legacy link
with only `?s=ABC234` still opens the handheld in that private session. A
typed bare session code opens its room picker. Neither path requires an account.

## Connection lifecycle

1. Socket opens → client sends `hello {v, session, nickname, color, resume?}`.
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
   seat. Reopening PictoChat starts a fresh connection.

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
| Frame size | 64 KB (`MAX_FRAME_BYTES`) | `ws` closes with 1009 |
| Validation | `parseClientMsg` | Any invalid frame → `error bad_request`, counts as a strike |
| Strikes | 10 per connection | Close 1008 |
| Frame flood | 40 burst, 4/s refill (all frame types) | `error rate_limited` + strike |
| Messages | 6 per 10 s per seat | `error rate_limited` with the message id |
| Reports | 5 per minute per seat | `error rate_limited` |
| Room capacity | 16 | `full` |
| Replay history | 64 messages per room and 16 MiB estimated across the process (`MAX_REPLAY_BYTES`) | Oldest buffered drawings evicted |
| Seats per session | 96 | `error busy`, close 1013 |
| Global seats / sessions / sockets | 4000 / 2000 / 5000 (env) | `error busy` / close 1013 |
| Connections per IP | 12 (env), loopback exempt | Close 1008 |
| Slow consumer | > 1 MB buffered | Socket terminated |
| Server keepalive | ws ping every 20 s | Terminated if no pong |

Validation highlights: strict base64 (no stray `=`, no non-zero pad bits),
full RLE decode against `w×h` with ink indices ≤ 15, fixed width 228, height
a multiple of 16 up to 80. Nicknames are NFC-normalised, stripped of control,
format (zero-width, bidi overrides/isolates, BOM, tags), private-use and
line-separator characters, capped at two stacked combining marks, whitespace
collapsed, 1–10 code points. Validated objects are rebuilt from whitelisted
fields, so keys such as `__proto__` never travel further.

Client IP for per-IP limits uses the TCP peer address unless `TRUST_PROXY` is
set (`fly`, or a number of trusted `X-Forwarded-For` hops). Loopback peers are
exempt so local development and same-host reverse proxies are not capped
(**if you put nginx in front on the same host, set `TRUST_PROXY=1`**).

## Safety features

- **Mute (client-only)**: `ChatNet.mute(id)`, `unmute(id)`, `isMuted(id)`.
  Muted members' messages are dropped before they reach the UI. The list is
  stored per session in `sessionStorage` (`pc:mute:<session>`), so it lasts
  for the tab's lifetime and nobody else is told. Member ids are per seat:
  someone who comes back as a new seat after the grace period is not muted.
- **Report**: `ChatNet.report(memberId, seq?)` sends
  `{t:"report", member, seq?}`. A member-only report looks up the member in
  the session. A drawing report matches the sequence and author in the
  reporter's current room history and logs the author's profile from the
  time they sent it. Both are rate-limited and write one line to stdout:
  `[report] {"at":…,"session":"ABC123","room":0,"reported":"<id>","nickname":"…","seq":17,"reporter":"<id>"}`.
  No IP address or other PII is logged; the message content is not stored.
  The reporter gets `{t:"reported", member}`.

## Private vs public sessions

A random six-character code identifies each private session. Anyone with its
link or code can open it. Mute and report are available during a chat.

**Public sessions (a lobby anyone can join, like walking into range of a
stranger's DS) are NOT enabled.** Before enabling them we need at least:

1. **Operator path for reports**: reports go somewhere a human sees promptly
   (log drain + alert), with a documented response time and a way to act.
2. **Server-side enforcement**: kick/ban of a seat by id, and temporary
   per-IP / per-device bans that survive reconnects (in memory is fine).
3. **Report evidence**: keep the reported message's payload (it's tiny) with
   the report so moderators can see what was drawn; retention limit and
   deletion policy.
4. **Automatic mitigation**: hide a member's messages for everyone after N
   independent reports in a room, pending review.
5. **Stricter defaults**: lower message rate, longer cool-down for new seats,
   cap on rooms joined per minute, nickname filter for slurs.
6. **Age and content policy**: terms/community rules shown before joining a
   public room, and a minimum age statement.
7. **UI**: visible mute/report controls on each message and member (the client
   API exists; the UI is not wired yet), and a clear public/private indicator.
8. **Separate surface**: public rooms under a distinct code namespace so
   private invite codes can never collide with or be listed as public ones.
