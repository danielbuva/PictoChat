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

The protected production build enables `VITE_GITHUB_FEEDBACK` and Wrangler
enables production `PICTOCHAT_FEEDBACK_SUBMISSION`. Copy and download stay
available. Direct delivery becomes available after the production Worker and
Convex are configured. It requires acknowledgement that direct submissions
become public GitHub issues. Ordinary preview and local builds offer local
export by default. CI tests a separate opt-in package with mocked delivery.

The Worker and retained Node fixture share a relay. The browser posts to its
same-origin endpoint without cookies or a referer. The
relay checks the browser origin and issues an expiring, network-bound challenge.
Submission also checks the challenge's minimum age and the empty bot-trap
field. The relay forwards only the validated report, challenge nonce and one of
256 shared rate-limit bucket names. It derives the bucket from a keyed
signature of the trusted connection's network. Convex and GitHub receive no
connection address.

Convex authenticates its feedback routes with the dedicated bearer secret and
requires a GitHub token. The internal action opens issues only on
`danielbuva/dualscreen-space`. It assigns one existing label by category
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

## Owner configuration

Provision an expiring fine-grained `GITHUB_ISSUES_TOKEN` restricted to
`danielbuva/dualscreen-space` with Issues write permission. Put it in the **production
Convex deployment** environment only. Leave Convex preview deployments,
project-wide defaults and Cloudflare free of this token. The token owner needs
repository push access for GitHub to apply labels. Keep the normal `bug`,
`enhancement` and `documentation` labels in the repository.
[Convex environment variables](https://docs.convex.dev/production/environment-variables) · [GitHub issue creation](https://docs.github.com/en/rest/issues/issues#create-an-issue)

Set the following values through the secret store and the named deployments.
Use independent random 32-byte secrets encoded as 64 lowercase hex characters.
For Convex secrets, the authenticated operator can run `npx --no-install convex env set --prod NAME`
in a fresh operator shell and enter the value at the prompt. For Worker settings, use the named Worker's
dashboard or `npx --no-install wrangler secret put NAME --env production`
or `--env preview`. Verify names only. Run deployment smoke after configuring
the approved target.

| Setting | Destination |
| --- | --- |
| `CONVEX_SITE_URL` | Production Worker and preview Worker. Use the approved **production Convex HTTP site origin**, such as the `.convex.site` origin shown in deployment settings. |
| `PICTOCHAT_FEEDBACK_SECRET` | Same secret on production Worker and production Convex. |
| `PICTOCHAT_FEEDBACK_PREVIEW_SECRET` | Same separately scoped secret on preview Worker and production Convex. |
| `PICTOCHAT_FEEDBACK_PREVIEW_TRIGGER_SECRET` | Preview Worker. Load it separately into the authorized operator's process for the one synthetic check. |
| `PICTOCHAT_FEEDBACK_PREVIEW_EXPIRES_AT` | Production Convex. Use a decimal Unix timestamp in milliseconds within the next 24 hours. A one-hour window can be calculated with `node -p 'Date.now() + 3_600_000'`. |

## Hosted synthetic preview check

With owner authorization, precreate the `feedback-preview` repository label
and configure the short preview window. The authorized probe contacts the
preview Worker, obtains the same expiring challenge and submits a fixed
synthetic report. Production Convex verifies the preview-scoped bearer and
fixture independently before creating the issue. Each probe retry returns
the original issue number when GitHub confirmed creation. A seven-day receipt
deduplicates the single synthetic issue across challenges and key rotation.

Create the label if the repository does not already have it.

```sh
gh label create feedback-preview --repo danielbuva/dualscreen-space --description "Operator synthetic feedback checks"
```

```sh
node scripts/check-feedback-preview.mjs "$PREVIEW_ORIGIN" --confirm-public-synthetic-issue
gh issue close "$ISSUE_NUMBER" --repo danielbuva/dualscreen-space
```

Use the issue number returned by the probe. Confirm the `feedback-preview`
label and closed state. If the label or response is unconfirmed, search the
repository for **Synthetic DualScreen Space preview feedback check** and close the
matching issue before repeating a verification attempt. Remove the preview
credentials and expiration after the rehearsal. The preview application
continues to provide local feedback export at its normal URL.
[GitHub issue close](https://cli.github.com/manual/gh_issue_close)

## Verification and screenshot status

Run `npm test -- tests/unit/feedback.test.ts tests/unit/feedback-relay.test.ts`
and `npm run test:worker`. Run the production
[`feedback.spec.ts`](../tests/e2e/feedback.spec.ts) suite. Standard CI
exercises local export on the default package and uses a separately
built opt-in package with mocked GitHub delivery against the local Workers
test server. The byte gate covers both the lazy panel and offline shell.
The production health check exercises the live challenge and rejects an empty
submission without creating an issue.

```sh
node scripts/check-release.mjs --expect-private-only --expect-hosted-feedback "$PRODUCTION_ORIGIN"
```

Screenshot attachment is deferred. The normal console scene can contain
private chat, game screens, user artwork and game-card labels even when a user
consents to share it. A future attachment must come from a separately rendered,
allowlisted scene that excludes all four sources and presents the exact
export for explicit approval.

Combined release verification uses the ordinary browser suite for the default app
and a separate disposable Convex fixture for public drawing rooms. The two
features have independent bearer secrets and the public room gate can stay
closed while feedback is enabled.
