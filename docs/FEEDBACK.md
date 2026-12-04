# Feedback reports

The Feedback link opens a local form in either console view, including after
installing and reopening offline. Choose a category and write a plain-text
description. Use **Copy report** or **Download report** to save the text
on this device and share it yourself. If clipboard access fails, the form
focuses and selects the complete report text for manual copying. The
unchecked diagnostics option shows the exact snapshot before export.

The snapshot includes browser family and major version, console model and view,
graphics preset, a coarse GPU tier when detected, model detail and frame cap,
rounded navigation and first-paint timings, and fixed renderer or graphics
error categories seen in the last ten minutes. It uses no raw error, URL,
renderer name, guest profile, room, chat, cartridge, game or save fields.
The form rejects common private-data formats and asks for a symptom
description because private information can still be typed as ordinary prose.

## Relay and GitHub

The private preview and production Worker leave `VITE_GITHUB_FEEDBACK`
and `PICTOCHAT_FEEDBACK_SUBMISSION` off. An isolated browser build can set
`VITE_GITHUB_FEEDBACK=true` to exercise the optional delivery form. The form
requires acknowledgement that direct submissions become public GitHub issues.
For actual delivery, the Worker additionally needs `PICTOCHAT_FEEDBACK_SUBMISSION=true`
and a compatible `GITHUB_FEEDBACK` service binding. The binding is absent from
the private preview and production configuration. CI simulates delivery in the
browser and checks the deployed Worker route's unavailable response locally.

The retained Node/Convex delivery implementation is tested separately. The
browser posts to its same-origin endpoint without cookies or a referer. The
relay checks the browser origin and issues an expiring, network-bound challenge.
Submission also checks the challenge's minimum age and the empty bot-trap
field. The relay forwards only the validated report, challenge nonce and one of
256 shared rate-limit bucket names. It derives the bucket from a keyed
signature of the trusted connection's network. Convex and GitHub receive no
connection address.

Convex authenticates its feedback routes with the dedicated bearer secret and
requires a GitHub token. The internal action opens issues only on
`danielbuva/PictoChat`. It assigns one existing label by category
(`bug`, `enhancement` or `documentation`) and renders the reporter's text as
a literal code block. The deployment allows a burst of four submissions and
refills at 20 per day. A shared network bucket allows a burst of two and
refills at two per hour.

Each outgoing issue has a Convex receipt keyed by the request nonce and a
private fingerprint of the normalized category and description. A stored
receipt prevents repeated delivery after concurrent submits or ambiguous
external responses. Convex schedules its deletion after seven days. Receipts
contain no description or diagnostics. Changing the relay key starts a new
fingerprint period. The rate limits and bounded receipt lifetime keep this
feature within the Free deployment's database budget.
[Convex deployment limits](https://docs.convex.dev/production/state/limits)

For a future authorized delivery environment, set a dedicated, random 32-byte
secret encoded as 64 lowercase hex characters as `PICTOCHAT_FEEDBACK_SECRET`
in the Node relay and Convex deployment settings.
Use the existing `CONVEX_SITE_URL` on the relay, and configure its permitted
browser origins and trusted proxy. Add `GITHUB_ISSUES_TOKEN` only in Convex.
Use an expiring fine-grained token restricted to the PictoChat repository with
Issues write permission. Preview installations should leave the token unset.
[GitHub create-an-issue permissions](https://docs.github.com/en/rest/issues/issues#create-an-issue)

## Verification and screenshot status

Run the feedback and relay unit tests and the production
[`feedback.spec.ts`](../tests/e2e/feedback.spec.ts) suite. Standard CI
exercises local export on the default package and uses a separately
built opt-in package with mocked GitHub delivery against the local Workers
test server. The byte gate covers both the lazy panel and offline shell.

Screenshot attachment is deferred. The normal console scene can contain
private chat, game screens, user artwork and game-card labels even when a user
consents to share it. A future attachment must come from a separately rendered,
allowlisted scene that excludes all four sources and presents the exact
export for explicit approval.

Combined release verification uses the ordinary browser suite for the default app
and a separate disposable Convex fixture for public drawing rooms. The two
features have independent bearer secrets and the public room gate can stay
closed while feedback is enabled.
