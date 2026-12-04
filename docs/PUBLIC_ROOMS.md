# Public PictureChat operations

Public rooms open only after the owner approves the pinned release and the hosted checks pass. The solitary operator reviews serious escalations and appeals. Normal enforcement runs automatically. The private Worker path and local play can operate with public rooms closed. [Owner actions](OWNER_ACTIONS.md#needed-for-public-rooms) · [Release gates](V1_GOAL.md#release-gates) · [Draft safety assessment](PUBLIC_ROOMS_RISK.md)

## Prepare an isolated preview

1. Select the exact candidate commit. Confirm the dedicated `public-preview` Worker target, matching Convex deployment and a disposable restore target. Authorize access in the platform dashboards. Check restricted email and provider retention before putting anything except synthetic fixtures into the deployment.
2. Deploy the matching Convex code with the scoped preview deploy key from the operator secret store. Set `DUALSCREEN_PUBLIC_ROOMS=true` on that isolated deployment, and explicitly keep its runtime gate closed during provisioning. Use `moderation:setEnabled` with the selected deployment. Set the matched relay secret there. Keep the production Convex gate false.
3. Build the client with `VITE_PUBLIC_ROOMS=true` and package the approved Worker from the same checkout. Use the `public-preview` Wrangler environment. Configure the public Convex origin, cohort and relay credentials, Turnstile widget and operator key on the hosted Worker. Confirm `PUBLIC_MODERATION_EMAIL` sends from `moderation@dualscreen.space` to the verified operator address. The ordinary preview and production configurations retain the private-first release defaults until explicitly promoted.
4. Run the closed-gate checks first. `/api/public-rooms` should publish no rooms, `/ws/public` should decline upgrades, and private room joins and drawings should still work. Record the Worker version, exact commit, site origin and both deployment names.
5. Open only the isolated preview using [the gate procedure](#close-or-open-public-rooms). Verify 13+ confirmation and rules, actual Turnstile validation and expiry, filtered names and text, the newcomer delay, room capacity, and history clearing on leave or rejoin. Check the victim and uninvolved peers in independent browser contexts. Verify a report hides for the reporter immediately, a qualifying hold hides it for everyone, and a muted device cannot post. Check the guest-data erase flow and replay of prior erasures in the disposable restore. [Recovery procedure](CONVEX_RECOVERY.md)
6. Use harmless labelled drawings and synthetic report details. Submit one child-safety and one threat or illegal-content report. Confirm immediate hiding, receipt of the child-safety email and delivery of the daily digest, then review the case through the protected operator queue. Apply and reverse a decision, verify the live effect, submit an appeal, verify owner queue priority and check the evidence-access record. Use a separate synthetic case to exercise preservation without making a real external report. Confirm an ordinary guest cannot read queue or evidence, apply a decision or open the gate. Check hosted usage and fail-closed behavior, then close the preview and check that private invitations still work.

Retain commit, Worker version, time and results for each report, mail, action, reversal, appeal, access-log and closure check. Keep case contents, guests’ identifiers and credentials out of the shared evidence. Verify both Chromium and WebKit and follow the existing real-phone and private-session approval steps. Before production, verify the approved settings again against the pinned release and get the owner’s explicit go decision. [Private launch procedure](LAUNCH.md)

## Close or open public rooms

The Worker exposes an owner-authenticated runtime gate at `POST /api/public-rooms/operator`. A successful close disables discovery and admission, invalidates connected sessions and empties live views, without deploying code. Confirm this with a browser that already has the room open and a second browser trying to join. The Worker persists the closed state locally. The owner can fence the Convex deployment independently. Start by verifying the intended origin and deployment. Load `DUALSCREEN_PUBLIC_OPERATOR_SECRET` from the operator secret manager into the process environment. Keep it out of shell arguments and terminal output.

```sh
PUBLIC_ROOM_ENABLED=false node --input-type=module <<'EOF_JS'
const origin = new URL(process.env.PUBLIC_ROOM_ORIGIN);
if (origin.protocol !== "https:" || origin.pathname !== "/" || origin.search || origin.hash || origin.username || origin.password) {
  throw new Error("Expected the approved HTTPS Worker origin");
}
const secret = process.env.DUALSCREEN_PUBLIC_OPERATOR_SECRET;
if (!/^[0-9a-f]{64}$/.test(secret ?? "")) throw new Error("Missing operator credential");
const requested = process.env.PUBLIC_ROOM_ENABLED;
if (requested !== "true" && requested !== "false") throw new Error("Expected an explicit gate state");
const response = await fetch(new URL("/api/public-rooms/operator", origin), {
  method: "POST",
  headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
  body: JSON.stringify({ enabled: requested === "true" }),
  redirect: "error",
  signal: AbortSignal.timeout(10_000),
});
if (!response.ok) throw new Error(`Could not confirm the gate action (HTTP ${response.status})`);
console.log(`Gate action accepted (HTTP ${response.status})`);
EOF_JS
```

For an independent closure fence, run the following from a clean checkout in the authenticated owner shell. Use the selected Convex deployment name and confirm it before execution.

```sh
npx --no-install convex run --deployment "$PUBLIC_CONVEX_DEPLOYMENT" moderation:setEnabled '{"enabled":false}'
```

Open only an authorized target. Verify its feature build and settings, set the Convex flag to `true` via the internal mutation, and run the gate command with `PUBLIC_ROOM_ENABLED=true`. The Worker requires the Convex deployment to be available and open before it opens. Confirm empty history on fresh joins. A reopened room requires new admission. If closure or reopening gives an ambiguous result, keep the Convex fence false and verify both paths before attempting to open again. Record the incident and confirmation times privately.

## Operator queue

Use the owner’s authenticated Convex account with MFA and select the intended deployment explicitly. The queue, evidence and actions are internal Convex functions. Public visitors and the public relay do not receive queue access. Keep a project with evidence restricted to trusted owners, including direct dashboard table access and backups. The Worker operator credential is only for runtime closure and opening.

```sh
npx --no-install convex run --deployment "$PUBLIC_CONVEX_DEPLOYMENT" moderation:queue \
  '{"status":"open","priority":"immediate","paginationOpts":{"numItems":20,"cursor":null}}'
```

Change `priority` to `digest` for serious non-child-safety escalations or `low` for appeals. Pass a returned cursor to get the next page. Open selected evidence from a protected terminal. Avoid recorded sessions and shared output. Evidence access is logged in Convex. Audit privileged dashboard access separately through platform controls. Use the case ID returned by the queue in place of `CASE_ID` below.

```sh
npx --no-install convex run --deployment "$PUBLIC_CONVEX_DEPLOYMENT" moderation:evidence '{"caseId":"CASE_ID"}'
npx --no-install convex run --deployment "$PUBLIC_CONVEX_DEPLOYMENT" moderation:review '{"caseId":"CASE_ID","decision":"restore"}'
```

| Queue action | Effect |
| --- | --- |
| `restore` | Releases the selected hold and can reverse a decision in the same case. Independent active restrictions may also apply. Expired or erased drawings do not return. |
| `uphold` | Confirms the selected decision. |
| `ban` | Restricts the device and any verified network cohort covered by the case. Shared networks can include uninvolved guests. |
| `preserve_and_report` | Preserves case evidence in restricted storage and returns an official reporting destination. The owner files a report manually when required. |

Use `moderation:audit` with the case ID to check evidence and decision events. Record the operator, decision, reason and time in the private case record. Notify users through approved channels when required, including available appeal options. Appeals should resolve against the relevant decision and can lead to a restore or reversal. Escalation email includes case references or counts; open evidence only through the authorized account. Check the queue directly if delivery is interrupted. Close public rooms when the operator cannot safely address escalations.

### Preserve and report

For an applicable U.S. provider report, confirm the reporting and preservation duties under 18 U.S.C. § 2258A with the operator’s legal contact. Act promptly when those duties apply. Select `preserve_and_report`, use the [NCMEC provider web form](https://report.cybertip.org/cybertip/) and retain the official receipt and case reference in the protected record. Keep the evidence in restricted storage. Keep case contents out of email, routine exports and shared logs. A completed U.S. CyberTipline submission covered by § 2258A has a one-year statutory preservation period and may require longer preservation. Record the applicable deadline and any extensions. Preserved evidence is excluded from automatic expiry. Follow official channels and legal guidance for other jurisdictions and immediate danger. [NCMEC CyberTipline](https://www.missingkids.org/gethelpnow/cybertipline) · [18 U.S.C. § 2258A](https://uscode.house.gov/us/usc/119-134/t18/s2258A/)

### Copyright notices

Use the published private address to receive takedown notices and counter-notices. Verify the sender’s required statements and the specified location. Keep the case references and communications in the protected incident record. For a qualifying notice, remove or disable access as appropriate and notify the affected sender when possible. When a valid counter-notice is received, promptly relay it to the claimant and follow the statutory timing and court-action rules if applicable. Record repeat infringement and enforce the termination policy in appropriate circumstances. Verify the public agent listing and notice contact before opening rooms. [Public copyright procedures](../client/public/legal/copyright.html) · [Copyright Office Section 512 guidance](https://www.copyright.gov/512/) · [Owner registration](OWNER_ACTIONS.md#needed-for-public-rooms)

## Load and Free-plan checks

Provider limits checked December 4, 2026. Measure the public workload on the actual deployed preview before opening production. Use isolated synthetic visitors and record time window, commit, payload sizes and number of visits. Attribute baseline usage separately so an empty dashboard window does not hide private, preview or project traffic.

| Allowance | Free limits | What to measure |
| --- | --- | --- |
| Cloudflare Worker | 100,000 dynamic requests/day and 10 ms CPU per ordinary invocation | Discovery, join and API requests, scheduled jobs and request CPU. Static asset requests are free. |
| Cloudflare SQLite Durable Objects | 100,000 requests/day, 13,000 GB-s/day, 5 million rows read/day, 100,000 rows written/day, 5 GB stored | Socket upgrades, alarms, gate RPCs, inbound application messages billed at 20:1, awake time, and storage activity. |
| Cloudflare Turnstile and Email Sending | 20 widgets with unlimited challenges. Email to verified destinations is free. | Actual hostname validation, verification failures and verified delivery to the operator. |
| Convex | 1 million function calls/month, 20 GB-hours/month of action compute, 1 GB/month database I/O, 0.5 GB database storage, 1 GB of file storage and 1 GB/month of file egress | Actions, database operations, calls, retained tables and indexes, and any provider-managed backup usage. |

[Workers limits](https://developers.cloudflare.com/workers/platform/limits/) · [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) · [Turnstile plans](https://developers.cloudflare.com/turnstile/plans/) · [Email Service pricing](https://developers.cloudflare.com/email-service/platform/pricing/) · [Convex limits](https://docs.convex.dev/production/state/limits)

Reuse the existing 12-minute visit and five-post assumption. Vary how many visits use public rooms. A public visit typically adds one dynamic discovery and one dynamic upgrade, plus any retries, moderation and data requests. The singleton public object schedules a shared visibility check approximately every 15 seconds when active, at most about 5,760 periodic checks per day. With five posts and three control frames, inbound WebSocket traffic contributes approximately 0.4 billable object requests per public visit at the 20:1 ratio. Budget 12 lease heartbeat calls per 12-minute visit. Admission, drawing writes, report processing and revision-triggered reconciliation have separate Convex calls and database I/O. Measure the full-room replay cost during an actual visibility revision change. A continuously awake 128 MiB object alone would consume 10,800 GB-s per day. [Private load baseline](DEPLOYMENT.md#loopback-load-and-cost-estimate) · [Cloudflare computation and hibernation billing](https://developers.cloudflare.com/durable-objects/platform/pricing/#compute-billing)

This table shows Convex sensitivity if all visits were public. It counts one write of the encoded drawing body per post. Reads, indexes, row metadata, reports, replay and case evidence cost additional I/O. Convert the measured bytes per public visit into a launch ceiling using the remaining database allowance after subtracting non-public usage and an operating margin.

| Monthly visits | Raw write traffic at 1 KiB/post | Raw write traffic at 8 KiB/post | Database I/O budget per public visit at 1 GB/month |
| ---: | ---: | ---: | ---: |
| 1,000 | 5.12 MB | 40.96 MB | 1,000,000 bytes |
| 30,000 | 153.6 MB | 1,228.8 MB | 33,333 bytes |
| 300,000 | 1,536 MB | 12,288 MB | 3,333 bytes |

For example, with 3,000 public visits out of 30,000 monthly visits, five maximum-size drawing bodies per visit use 122.88 MB before amplification. Discovery and admission add about 6,000 Worker requests. Four routine lease setup and teardown calls, five writes and 12 heartbeats per visit imply 63,000 Convex HTTP calls, plus up to 172,800 shared visibility calls over a 30-day month with continuously active rooms. Reports, reconciliation, nested functions and other project usage add to those figures. At 300,000 visits the existing private baseline already projects 400,000 SQLite writes per day, above the Free limit. Thus the current limits cannot support every workload at the existing traffic estimates. Production needs verified headroom and an owner-approved initial public load bound. Keep the rooms closed if measured usage, available quota or escalation coverage is insufficient. [Deployment cost baseline](DEPLOYMENT.md#loopback-load-and-cost-estimate) · [Convex usage limits](https://docs.convex.dev/production/usage-limits)

### Loopback results

The public Worker and disposable Convex backend at `796a2a2` delivered every synthetic drawing after 65 seconds of idle time. Each sender posted five drawings, with every active seat receiving an echo or peer copy. Each row is one run. Time includes the local Convex HTTP instrumentation proxy.

| Active seats | Encoded bytes per drawing | Drawings / peer copies / acknowledgements | Recipient p50 / p95 | Worker-to-Convex drawing request / response bytes |
| ---: | ---: | ---: | ---: | ---: |
| 4 | 1,188 | 20 / 60 / 20 | 57.57 / 108.82 ms | 28,040 / 6,660 |
| 16 | 8,160 | 80 / 1,200 / 80 | 179.13 / 349.67 ms | 669,920 / 61,052 |

The runs saw 52 and 176 Convex HTTP calls including setup and cleanup, respectively, with zero failed calls. The full-room run transferred 10,718,400 bytes of drawing frames to connected guests. HTTP body measurements describe transport only. They do not include database indexes, read amplification, provider metering or moderation and report workloads. [Raw measurements](benchmarks/cloudflare-public-relay.json)

Run the following on a fresh dedicated loopback Worker and matching disposable Convex deployment with loopback test Turnstile keys. Use fresh fixture data for each run so one run's enrollment tokens do not affect the next. The runner exercises admissions, keep-alives, and acknowledgment and fan-out of five drawings per peer. A follow-up run verified eight automatic pong replies from four peers across two keep-alive rounds and delivered all 20 drawings. It rejects external origins and prints measured application traffic and timings. Hosted Cloudflare and Convex dashboard readings remain the billing check.

```sh
node scripts/benchmark-public-relay.mjs http://localhost:8787 --peers=4
node scripts/benchmark-public-relay.mjs http://localhost:8787 --peers=16 --payload-bytes=8192
```
