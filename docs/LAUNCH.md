# DualScreen Space v1 launch

**Pending hosted preview verification and owner sign-off.** The branch, local relay rehearsals and CI fixtures provide release evidence. A hosted preview, real-phone approval, production deployment and `v1.0.0` tag still need their own receipts. Follow these steps in order. [Release status](STATUS.md#infrastructure-and-gates) · [Owner actions](OWNER_ACTIONS.md#needed-for-launch)

## 1. Owner setup and candidate

1. Confirm the Cloudflare account, the `dualscreen-space-preview` Worker on `workers.dev` and the production `dualscreen-space` Worker at `https://dualscreen.space`. The owner reports `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` are set in GitHub Actions. Restrict deployment credentials to trusted jobs and record credential names, scopes and expiry only. Confirm the Convex project and its separate preview and production keys. [Owner access and token scope](OWNER_ACTIONS.md#needed-for-launch) · [Cloudflare GitHub Actions setup](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/)
2. The legal pages list the approved operator and privacy/safety contact. Confirm who can approve deployment and rollback. Check that the hosted configuration matches the notice using the logging verification in step 2. [Privacy notice](../client/public/legal/privacy.html) · [Terms](../client/public/legal/terms.html)
3. Select the exact PR #1 head on `revive/vertical-slice`. Record its SHA and green standard CI URL. Require passing typecheck, unit, build, Workers runtime, production Chromium/WebKit, distribution and Brotli/gzip gates. Check affected visuals and timing on the reference machine. Shared-runner paired timing is advisory. [Release gates](V1_GOAL.md#release-gates)
4. Before production, complete the apex and www TLS setup, restricted Email Sending, and the production Web Analytics variable. Keep automatic analytics injection off. Confirm the deploy token can provision the diagnostics KV namespace. [Dashboard steps](OWNER_ACTIONS.md#production-domain-and-monitoring) · [Token scope](OWNER_ACTIONS.md#cloudflare-permissions)

Use the tracked lockfile and `npm ci` in a clean checkout. Start the preview only after the owner supplies access and authorizes that target.

## 2. Deploy and verify the private preview

From the clean candidate checkout, load the preview key from the operator’s secret manager as `CONVEX_DEPLOY_KEY`. Confirm the selected project and deploy to the named preview. Keep Convex public rooms and moderation disabled. Configure the preview-only synthetic feedback credentials for the approved probe. Keep public-room and sync credentials out of this launch.

```sh
npx --no-install convex deploy --preview-name dualscreen-space-preview
```

For an existing `dualscreen-space-preview`, record its current Worker version, cache ID and matching private configuration before replacing it. After the owner authorizes the exact candidate, a trusted maintainer applies `cloudflare-preview` to PR #1 from the same repository’s `revive/vertical-slice` branch. **Deploy Workers** builds the private package and deploys that preview Worker. Keep the approved preview version stable for the phone checks. If the candidate changes, verify the new revision before requesting approval.

If the label is missing, create it with `gh label create cloudflare-preview --description "Deploy the approved private preview"`. Remove it before reapplying it for an approved replacement candidate.

```sh
gh label list --search cloudflare-preview
gh pr edit 1 --add-label cloudflare-preview
gh run list --workflow deploy-workers.yml --commit "$APPROVED_SHA"
```

Set `PREVIEW_ORIGIN` to the deployed preview’s HTTPS origin. Use the origin without an invitation path or query.

```sh
node scripts/check-release.mjs --expect-private-only "$PREVIEW_ORIGIN"
```

Verify health, HTTPS/HTTP/2, WSS, headers, CSP, compressed assets, matching service-worker/cache ID and private drawing acknowledgement. The smoke also checks rejection of an untrusted origin, closed public discovery/upgrades and a local-only ordinary preview feedback panel. Record the origin, deployed SHA, Worker version, cache ID and results. If using an optional custom domain, repeat the smoke on that origin. [Release checker](../scripts/check-release.mjs) · [Hosting preflight](DEPLOYMENT.md#cloudflare-v1-preflight)

Verify that the hosted Worker has invocation logs off and URL query redaction on as configured in `wrangler.toml`. With synthetic invitations and reports, inspect the structured abuse-report rows and Cloudflare-added metadata for raw invite query strings, credentials, drawing contents, game data and IP addresses. Confirm Workers Logs retain collected reports for at most seven days. Check active replay expiry separately from Cloudflare’s SQLite recovery window. The preview must keep automatic client error reports and analytics off. Record the verified settings and retention before publication. [Workers Logs settings and limits](https://developers.cloudflare.com/workers/observability/logs/workers-logs/) · [Observability pricing](https://developers.cloudflare.com/observability/pricing/) · [SQLite recovery](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/#pitr-point-in-time-recovery-api)

### Preview feedback issue

After the owner authorizes the exact preview and its production Convex destination, take a protected checkpoint including file storage of any existing data using the recovery runbook. Verify the clean checkout at `APPROVED_SHA`. The following command deploys schema and functions together to the specified production Convex project using the scoped production deploy key. Its time-limited synthetic receiver lets the preview Worker test feedback while the production site awaits approval. Keep public rooms disabled. Store the fine-grained GitHub token only in production Convex. [Checkpoint instructions](CONVEX_RECOVERY.md#hosted-procedure) · [Owner credentials](OWNER_ACTIONS.md#github-issue-submission) · [Feedback relay](FEEDBACK.md)

```sh
test "$(git rev-parse HEAD)" = "$APPROVED_SHA"
npx --no-install convex deploy
```

Verify the repository has a `feedback-preview` label. Load `PICTOCHAT_FEEDBACK_PREVIEW_TRIGGER_SECRET` from the operator’s secret store into the command environment.

```sh
gh label list --search feedback-preview
node scripts/check-feedback-preview.mjs "$PREVIEW_ORIGIN" --confirm-public-synthetic-issue
```

Create the test label if it is missing. The script publishes a fixed synthetic report and returns its verified label and issue URL. Record the issue number as `ISSUE_NUMBER`, then close that issue and confirm its state.

```sh
gh issue close "$ISSUE_NUMBER" --repo danielbuva/dualscreen-space
gh issue view "$ISSUE_NUMBER" --repo danielbuva/dualscreen-space --json number,url,state,labels
```

On an ambiguous result, locate the synthetic issue before repeating the test. Close a confirmed test issue even if its label is missing. Verify closure, then revoke the temporary secret and expiry in Convex before removing the temporary Worker secrets. Cloudflare creates a new Worker version when secrets change. Rerun the release smoke and record its new version and cache ID. If there is only one verified compatible version, remove and reapply the preview label while PR #1 is open, redeploy the same approved SHA and verify the second version. Keep these two version IDs for the rehearsal. [Feedback procedure](FEEDBACK.md) · [Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/)

## 3. Cross-network test and phone approval

- On **two independent networks**, use separate browser profiles. For example, keep one device on Wi-Fi and one on cellular with Wi-Fi off. Create a private invitation, open the link or scan its QR on the other device, and verify both guests reach the intended room. Draw and send in both directions. Interrupt and restore one connection, then send again. Check presence, order and absence of duplicates. Record both network types and the result. Keep the invite URL, session code, nicknames and drawing contents out of shared evidence.
- The owner tests this **same preview revision** on a real iPhone in Safari and a real Android phone in Chrome. Include the Safari Home Screen hint, device backup reminder and chat PNG share or download. Record device, OS/browser, date, network, revision and results. Include any VoiceOver/TalkBack checks actually performed. [Phone checklist](DEVICE_CHECKLIST.md#before-approving-the-v1-preview) · [Accessibility evidence and limits](ACCESSIBILITY.md)
- The owner records **approve** or **hold** against the revision after reviewing the cross-network result, both phone results and the release evidence. Complete the remaining WCAG 2.2 AA review before requesting production approval. Fix launch blockers and repeat affected checks before requesting sign-off. [Open accessibility verification](ACCESSIBILITY.md#open-verification)

## 4. Merge, deploy from main and verify

After sign-off, merge PR #1 with the approved head pinned to `APPROVED_SHA`. Fetch `main`, verify its release tree matches the approved preview, and require green standard CI on the release revision. If the release tree changed, verify it on preview and obtain approval for that revision.

```sh
gh pr merge 1 --merge --match-head-commit "$APPROVED_SHA"
git fetch origin main
git switch --detach origin/main
git diff --exit-code "$APPROVED_SHA" HEAD
git rev-parse HEAD
```

Record this SHA as `PRODUCTION_SHA`. Confirm the production Convex project and deployment. Replace the key in the shell with the production `CONVEX_DEPLOY_KEY` from the operator’s secret manager. Take a protected backup checkpoint before changes to existing Convex data. Deploy the pinned functions.

```sh
npm ci
npx --no-install convex deploy
```

Manually dispatch **Deploy Workers** from the approved `main` revision to deploy `dualscreen-space`. The workflow checks that `production_sha` matches the dispatch revision before checking out or deploying. Confirm the protected production target and check the workflow result against `PRODUCTION_SHA`. The owner attaches `dualscreen.space` in the dashboard before production. Set `PRODUCTION_ORIGIN=https://dualscreen.space` and repeat the smoke and logging verification in step 2.

```sh
gh workflow run deploy-workers.yml --ref main -f production_sha="$PRODUCTION_SHA"
gh run list --workflow deploy-workers.yml --commit "$PRODUCTION_SHA"
node scripts/check-release.mjs --expect-private-only --expect-hosted-feedback "$PRODUCTION_ORIGIN"
node scripts/check-production-domain.mjs "$PRODUCTION_ORIGIN"
dig +short MX cf-bounce.dualscreen.space
dig +short TXT cf-bounce.dualscreen.space
dig +short TXT cf-bounce._domainkey.dualscreen.space
dig +short TXT _dmarc.dualscreen.space
```

Verify the deployed SHA, Worker version and cache ID. At the production origin repeat an independent private invitation and drawing exchange, verify feedback availability and local report export, then verify first load and offline reopen with a cached lawful fixture. Record evidence and the rollback target. Keep publication on hold if verification fails.

Confirm the production Cron runs and the operator is a verified destination under Email Routing → Destination Addresses. Log any authorized test-mail receipt separately from the Cron result. Inspect a synthetic invite navigation in a clean browser and confirm analytics uses only the fixed page. Check that Cloudflare Web Analytics counts the page and the payload carries no invite details. Use the production dashboard to confirm Worker and Durable Object usage. [Monitoring](DEPLOYMENT.md#production-monitoring-and-limits) · [Cron events](https://developers.cloudflare.com/workers/configuration/cron-triggers/#view-past-events)

Send one fixed synthetic error, expect HTTP 204 and verify the new record's approved fields and 30-day expiry in the diagnostics KV namespace.

```sh
curl --max-time 10 -fsS -o /dev/null -w '%{http_code}\n' \
  -H "Origin: $PRODUCTION_ORIGIN" -H "Content-Type: application/json" \
  --data '{"category":"runtime","browser":"Other","model":"lite","preset":"low","stack":[{"group":"app","line":1,"column":1}]}' \
  "$PRODUCTION_ORIGIN/api/diagnostic-report"
```

## 5. Rollback and Convex restore

After production verification, rehearse rollback on the preview Worker. Select its **previous verified Worker version** with matching private-only configuration and a compatible Durable Object migration. Clients may reconnect after the deployment changes. Dispatch the rollback from `main` so GitHub Actions supplies the existing Cloudflare credentials. [Cloudflare version rollback](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/)

```sh
gh workflow run deploy-workers.yml --ref main \
  -f rollback_environment=preview \
  -f rollback_version="$WORKER_GOOD_VERSION" \
  -f rollback_origin="$PREVIEW_ORIGIN"
```

Identify the dispatched run, then wait for the successful restore before checking the preview.

```sh
gh run list --workflow deploy-workers.yml --branch main --event workflow_dispatch
gh run watch "$ROLLBACK_RUN_ID" --exit-status
node scripts/check-release.mjs --expect-private-only "$PREVIEW_ORIGIN"
```

Verify the previous version and cache ID, fresh navigation and an existing browser profile’s offline reload. If the rehearsal versions have different cache IDs, also verify the update notice and active cache transition. Dispatch again with the release candidate's Worker version ID to restore preview. Worker version rollback leaves bound data in place. [Rollback and recovery](DEPLOYMENT.md#rollback-and-recovery)

Convex data recovery is a separate procedure. For the rehearsal, take a protected backup including file storage and restore it to an **identified disposable deployment** on the owner’s team. Fence the destination before import, use only authorized data and record the checkpoint, target, verified code revision and results. Restore code and environment settings separately, reapply erasures where applicable and confirm public access stays closed. A production restore requires an incident owner, explicit approval and a fresh checkpoint before replacing live data. [Exact recovery procedure](CONVEX_RECOVERY.md#hosted-procedure)

For a disposable restore rehearsal, use a fresh logged-in operator shell with access to the two named deployments. Clear `CONVEX_DEPLOY_KEY` if the shell inherited it, since the CLI selects these targets by `--deployment`. Verify the source and disposable target names in the dashboard, choose a restricted local path for `BACKUP_ZIP` and use synthetic preview records. The restore replaces all data in the disposable target. Keep the CLI confirmation enabled and check the displayed destination before accepting.

```sh
npx --no-install convex export --deployment "$BACKUP_SOURCE" --include-file-storage --path "$BACKUP_ZIP"
npx --no-install convex env set --deployment "$DISPOSABLE_TARGET" PICTOCHAT_RESTORE_MODE true
npx --no-install convex env set --deployment "$DISPOSABLE_TARGET" PICTOCHAT_PUBLIC_ROOMS false
npx --no-install convex import --deployment "$DISPOSABLE_TARGET" --replace-all "$BACKUP_ZIP"
npx --no-install convex run --deployment "$DISPOSABLE_TARGET" moderation:setEnabled '{"enabled":false}'
```

Check the expected synthetic rows and closed gates, retain the restore evidence, and handle the snapshot under the owner’s retention policy. Use the recovery runbook for erasure replay and production incident safeguards.

## 6. Tag the verified production release

After production verification and both recovery rehearsals, confirm `PRODUCTION_SHA` is the deployed `main` revision, attach the smoke and recovery receipts, then create and publish its annotated tag. Use an unused tag name and stop if it already exists.

```sh
git tag -a v1.0.0 "$PRODUCTION_SHA" -m "DualScreen Space v1.0.0"
git push origin refs/tags/v1.0.0
```

Record the tag, revision, production URL, deployment time, CI run, preview sign-off and rollback target in the release handoff. The sequence above keeps ordinary v1 preview and production public access closed. The moderated public-room rollout has a separate isolated preview and exact-revision owner go decision. [Public room rollout](PUBLIC_ROOMS.md)
