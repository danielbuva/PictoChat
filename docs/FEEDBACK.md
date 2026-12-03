# Feedback delivery

The Feedback link opens an on-demand form in either console view. Visitors
choose a category, write a plain-text description and acknowledge that GitHub
issues are public. The unchecked diagnostics option shows the exact snapshot
before sending it. No feedback requests are made until the form opens.

The snapshot includes browser family and major version, console model and view,
graphics preset, a coarse GPU tier when detected, model detail and frame cap,
rounded navigation and first-paint timings, and fixed renderer or graphics
error categories seen in the last ten minutes. It uses no raw error, URL,
renderer name, guest profile, room, chat, cartridge, game or save fields.
Descriptions reject common private-data formats and are published as plain
text in a code block. The form asks for a symptom description because private information
can still be typed as ordinary prose.

## Relay and GitHub

The browser posts to the existing same-origin Node relay without cookies or a
referer. The relay checks the browser origin and issues an expiring,
network-bound challenge. Submission also checks the challenge's minimum age
and the empty bot-trap field. The relay forwards only the validated report,
challenge nonce and one of 256 shared rate-limit bucket names. It derives the
bucket from a keyed signature of the trusted connection's network. Convex and
GitHub receive no connection address.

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

Set a dedicated, random 32-byte secret encoded as 64 lowercase hex characters
as `PICTOCHAT_FEEDBACK_SECRET` in the Node relay and Convex deployment settings.
Use the existing `CONVEX_SITE_URL` on the relay, and configure its permitted
browser origins and trusted proxy. Add `GITHUB_ISSUES_TOKEN` only in Convex.
Use an expiring fine-grained token restricted to the PictoChat repository with
Issues write permission. Preview installations should leave the token unset.
[GitHub create-an-issue permissions](https://docs.github.com/en/rest/issues/issues#create-an-issue)

## Verification and screenshot status

Run the focused tests with `npm test -- tests/unit/feedback.test.ts tests/unit/feedback-relay.test.ts`
and `E2E_PORT=9012 npx playwright test tests/e2e/feedback.spec.ts --workers=1`.
The backend tests execute the Convex functions against an in-memory backend
and mock GitHub. No issue is created. The production feedback panel and its stylesheet total
3,492 bytes Brotli and 4,069 bytes gzip. Against `d621fc4`, the first flat
view grew by 300 bytes Brotli and 475 bytes gzip. The compressed-byte gate
covers both the entry and the lazy panel.

Screenshot attachment is deferred. The normal console scene can contain
private chat, game screens, user artwork and game-card labels even when a user
consents to share it. A future attachment must come from a separately rendered,
allowlisted scene that excludes all four sources and presents the exact
export for explicit approval.

Combined release verification uses the ordinary browser suite for the default app
and a separate disposable Convex fixture for public drawing rooms. The two
features have independent bearer secrets and the public room gate can stay
closed while feedback is enabled.
