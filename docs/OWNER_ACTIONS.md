# Owner actions

<a id="needed-for-launch"></a>

## Needed for v1 launch

1. <a id="hosting-and-public-moderation"></a>**Cloudflare.** The GitHub Actions deployment secrets are set. Confirm the Free account and deployment approver. Set `CLOUDFLARE_PREVIEW_ORIGIN` in the protected preview environment to `https://dualscreen-space-preview.<account>.workers.dev` using the account’s actual subdomain and no trailing slash. Check the token’s KV permission. Before production, attach the apex and configure the www redirect, TLS, health email and manual Web Analytics. [Token permissions](#cloudflare-permissions) · [Dashboard steps](#production-domain-and-monitoring)
2. <a id="convex-deployment"></a>**Convex.** Identify the DualScreen Space project and its preview and production deployment names. Grant project-scoped access. Store the preview and production deploy keys separately in the operator’s secret manager for the documented CLI commands. Keep public rooms and hosted sync disabled. [Deploy key scopes](https://docs.convex.dev/cli/deploy-key-types) · [Launch commands](LAUNCH.md)
3. **GitHub feedback.** Set the production and short-lived preview credentials below directly in Cloudflare and Convex. The hosted preview will publish one labelled synthetic issue, then close it. [Feedback credentials](#github-issue-submission)
4. **Operator and retention.** Daniel Valdecantos and `daniel.valdecantos+pictochat@gmail.com` are set. Confirm the deployed settings match the privacy notice, including seven-day Workers Logs, 30-day error records and the separate SQLite recovery window. [Privacy](../client/public/legal/privacy.html) · [Hosted log checks](LAUNCH.md#2-deploy-and-verify-the-private-preview)
5. **Preview phones.** Once the cross-network chat check passes, run iPhone Safari and Android Chrome on the same preview revision and send an approve or hold decision. [Phone checklist](DEVICE_CHECKLIST.md#before-approving-the-v1-preview)

### Cloudflare permissions

Use the Free plan and scope the GitHub token to the selected account. Grant **Workers Scripts Edit** (Workers Scripts Write in the API) for code, assets and Durable Object migrations, and **Workers KV Storage Edit** (Workers KV Storage Write in the API) so Wrangler can provision the diagnostics namespace on first production deploy. Add **Account Settings Read** only if Wrangler reports a missing account settings read permission. A granular per-Worker Editor can update existing Workers. The account owner can create the Workers if that role cannot. Use the owner's separate zone access for domain, DNS, TLS, email and analytics setup. [Token permission names](https://developers.cloudflare.com/fundamentals/api/reference/permissions/#account-permissions) · [KV provisioning](https://developers.cloudflare.com/workers/wrangler/configuration/#automatic-provisioning) · [Worker roles](https://developers.cloudflare.com/workers/authorization/workers/) · [Asset upload](https://developers.cloudflare.com/api/resources/workers/subresources/scripts/subresources/assets/subresources/upload/methods/create/)

### Production domain and monitoring

1. Confirm `dualscreen.space` uses Cloudflare DNS. In Workers & Pages → `dualscreen-space` → Settings → Domains & Routes, attach it as a Custom Domain. This uses Workers Editor and Workers Routes Write on the zone. Create the Worker with that name if needed. In the zone DNS, keep a working proxied `www` record or create a proxied A record for `www` pointing to `192.0.2.1` if none exists. Wait for TLS on both hostnames. [Worker custom domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/) · [Domain permissions](https://developers.cloudflare.com/workers/authorization/workers/#routes-and-custom-domains) · [Proxied redirect record](https://developers.cloudflare.com/pages/how-to/www-redirect/)
2. In zone Rules → Overview, create a Single Redirect from `http*://www.dualscreen.space/*` to `https://dualscreen.space/${2}` with status 301 and **Preserve query string** enabled. Under SSL/TLS → Edge Certificates, enable HSTS with a 12-month max-age after TLS is active. Leave include-subdomains and preload off. [Redirect rule](https://developers.cloudflare.com/rules/url-forwarding/examples/redirect-www-to-root/) · [HSTS](https://developers.cloudflare.com/ssl/edge-certificates/additional-options/http-strict-transport-security/)
3. Under Compute → Email Service → Email Sending, onboard `dualscreen.space` for `health@dualscreen.space`. Under Email Routing → Destination Addresses, add `daniel.valdecantos+pictochat@gmail.com` and follow the confirmation email. Confirm Cloudflare’s MX and SPF at `cf-bounce.dualscreen.space`, DKIM at `cf-bounce._domainkey.dualscreen.space`, and DMARC at `_dmarc.dualscreen.space`. Cloudflare preserves an existing DMARC policy. Check other senders against that policy before any change. Free-plan sending to the verified operator address is free. [Destination verification](https://developers.cloudflare.com/email-service/configuration/destination-addresses/) · [DNS records](https://developers.cloudflare.com/email-service/configuration/domains/) · [Free sending](https://developers.cloudflare.com/email-service/)
4. In Cloudflare Web Analytics add the apex site for manual setup. Leave automatic beacon injection off. In GitHub Settings → Environments → production, add `CLOUDFLARE_WEB_ANALYTICS_TOKEN` as an environment variable with the manual site's public token. [Manual setup](https://developers.cloudflare.com/web-analytics/get-started/) · [Analytics privacy](https://developers.cloudflare.com/web-analytics/about/)
5. In Cloudflare Billing → Spend Management, set dollar thresholds and the operator email for Workers and Durable Objects if available. Leave **Block usage** off for notifications only. The documented alerts cover billable usage. For the daily Free quotas, check Workers & Pages → Worker → Metrics and the Durable Objects account and namespace metrics. [Spending email alerts](https://developers.cloudflare.com/billing/manage/spend-management/) · [Workers metrics](https://developers.cloudflare.com/workers/observability/metrics-and-analytics/) · [Durable Object metrics](https://developers.cloudflare.com/durable-objects/observability/metrics-and-analytics/) · [Daily allowances](DEPLOYMENT.md#cloudflare-v1-preflight)

### GitHub issue submission

Store all values in the provider dashboards or a local secret store. Use encrypted Worker secrets for the Worker entries below, including the Convex origin, so a subsequent deploy preserves them. The launch handoff needs the deployment names and confirmation of setup.

| Where | Required configuration |
| --- | --- |
| Production Convex | Create an expiring fine-grained GitHub token restricted to `danielbuva/PictoChat` with repository **Issues write** permission. Store it as `GITHUB_ISSUES_TOKEN` only here. Add `PICTOCHAT_FEEDBACK_SECRET` for normal delivery. |
| Production Worker | Set `CONVEX_SITE_URL` to the production Convex HTTP actions origin. Set `PICTOCHAT_FEEDBACK_SECRET` to the matching production value. |
| Preview Worker and production Convex | Set a separate matching `PICTOCHAT_FEEDBACK_PREVIEW_SECRET`. Set `CONVEX_SITE_URL` on the preview Worker to the production HTTP actions origin. On production Convex set `PICTOCHAT_FEEDBACK_PREVIEW_EXPIRES_AT` to the agreed test window end as Unix milliseconds, no more than 24 hours after the test starts. |
| Preview Worker and operator secret store | Store a third credential as `PICTOCHAT_FEEDBACK_PREVIEW_TRIGGER_SECRET`. The authorized test runner loads it from the secret store. |

Generate each shared or trigger credential independently as 32 random bytes encoded in 64 lowercase hexadecimal characters. Remove the preview credentials and expiry setting when the test is complete. [Feedback verification](FEEDBACK.md) · [GitHub token permissions](https://docs.github.com/en/rest/issues/issues#create-an-issue) · [Convex environment variables](https://docs.convex.dev/production/environment-variables)

## Later

The following entries preserve requirements for dormant features and future hardware comparisons. They require separate owner authorization after v1.

### Physical hardware

- [ ] Measure the original DS and DS Lite stable open stops, and the full end of free travel on all four models. Record model code, hinge condition, three readings per position, tool resolution and spread. Nintendo documents the DSi and DSi XL stable stops. [Published angles and physical measurement method](HARDWARE.md#hinge-stops-and-travel).
- [ ] Measure the physical stylus assemblies on all four consoles and record the fit and release feel. Follow the model-specific measurements in the [stylus hardware checklist](DEVICE_CHECKLIST.md#stylus-reference-hardware).

### Public rooms and moderation

- [ ] Before public rooms are enabled, confirm the intended age policy and provide the private safety contact. Designate the person or team who will review reports, state their response expectations and grant scoped access. Verify that the operator receives a test report, can review its evidence, and can apply and reverse a decision. [Public room rules](../client/public/legal/terms.html#public-rooms), [v1 requirements](V1_GOAL.md#communication), [networking safeguards](NETWORKING.md#private-vs-public-sessions).
- [ ] For isolated public-room staging, set the same `PICTOCHAT_RELAY_SECRET` on the relay and its Convex deployment. Set a distinct `PICTOCHAT_COHORT_KEY` on the relay only; both are random 32-byte values encoded in lowercase hex. Configure `CONVEX_SITE_URL` on the relay and record which staging apps share the credential. Keep the public gates closed until the launch checks pass. [Public relay configuration](../convex/README.md#relay-interface).
- [ ] Before enabling public access, verify hosted backup, disposable restore and reapplication of confirmed erasures. Record the operator and checkpoint. [Public-data recovery](CONVEX_RECOVERY.md)

### Hosted sync

- [ ] Before enabling hosted sync, approve the opt-in data scope and access, storage and deletion policies. Verify that an authorized user can erase their synced data after recovery. Local console configurations and device archives work independently. [Local backups](LOCAL_BACKUPS.md)

### RetroAchievements

- [ ] Confirm the direct browser integration with RetroAchievements support for the chosen public origin. Ask for the supported token and game-identification endpoints, the required allowed origins and headers, and how a browser should send the unique DualScreen Space client identity. Specify casual-only use and provide the public project or preview URL. A synthetic, unauthenticated probe on 2026-12-03 found no CORS permission on the current emulator endpoint responses. Keep raw ROMs, saves and authenticating credentials local. [Official emulator integration guide](https://github.com/RetroAchievements/rcheevos/wiki/rc_client-integration#user-agent-header).
- [ ] After the first public release has been available for at least six months and the compliance checklist is met, send RAdmin an on-site direct message requesting hardcore review. Include the release date, public URL, client identity/version and compliance evidence. Record written approval before enabling hardcore mode. Hardcore is deferred beyond v1.0. [Hardcore requirements and contact](https://docs.retroachievements.org/general/hardcore-compliance-requirements.html).
