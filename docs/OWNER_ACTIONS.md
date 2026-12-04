# Owner actions

<a id="needed-for-launch"></a>

## Needed for v1 launch

1. <a id="hosting-and-public-moderation"></a>**Cloudflare.** The owner has set `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` in GitHub Actions. Confirm the Free account, who can approve deployments, and the account’s `workers.dev` subdomain for `dualscreen-space-preview`. Before production, open Workers & Pages → `dualscreen-space` → Settings → Domains & Routes, choose Custom Domain and attach `dualscreen.space`. Create the Worker with that exact name if it does not exist yet. Wait for the certificate to be active before production verification. [Deploy steps](LAUNCH.md#2-deploy-and-verify-the-private-preview) · [Cloudflare custom domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)
2. <a id="convex-deployment"></a>**Convex.** Identify the DualScreen Space project and its preview and production deployment names. Grant project-scoped access and put each `CONVEX_DEPLOY_KEY` in its protected environment. Keep public rooms and hosted sync disabled. [Deploy key scopes](https://docs.convex.dev/cli/deploy-key-types) · [Launch commands](LAUNCH.md)
3. **GitHub feedback.** Set the production and short-lived preview credentials below directly in Cloudflare and Convex. The hosted preview will publish one labelled synthetic issue, then close it. [Feedback credentials](#github-issue-submission)
4. **Operator and retention.** Daniel Valdecantos and `daniel.valdecantos+pictochat@gmail.com` appear in Privacy and Terms. Confirm the log policy on preview. Verify invocation logs are off, URL query strings are redacted and report logs retain no raw invite queries, credentials, drawing contents, game data or IP addresses. Confirm the documented Workers Logs retention of up to seven days. SQLite recovery has its own 30-day window. [Privacy](../client/public/legal/privacy.html) · [Hosted log checks](LAUNCH.md#2-deploy-and-verify-the-private-preview)
5. **Preview phones.** Once the cross-network chat check passes, run iPhone Safari and Android Chrome on the same preview revision and send an approve or hold decision. [Phone checklist](DEVICE_CHECKLIST.md#before-approving-the-v1-preview)

### Cloudflare permissions

If a new account is needed, create it on Workers Free. Limit the GitHub token to the selected account. Grant **Workers Scripts Edit** (Workers Scripts Write in the API) for code, assets and Durable Object migrations. The assets upload endpoint accepts that permission. Add **Account Settings Read** only if Wrangler needs to read account settings. A granular per-Worker Editor can update existing Workers. If the granular role cannot create the two Workers, the account owner can create them with Workers product Admin. If attaching a custom domain, the attaching operator needs Workers product Editor and **Workers Routes Write** on that zone. Keep the routine deployment token scoped to the Worker account. [Worker roles](https://developers.cloudflare.com/workers/authorization/workers/) · [Script upload](https://developers.cloudflare.com/api/resources/workers/subresources/scripts/methods/update/) · [Asset upload](https://developers.cloudflare.com/api/resources/workers/subresources/scripts/subresources/assets/subresources/upload/methods/create/) · [Custom domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)

### GitHub issue submission

Store all values in the provider dashboards or a local secret store. The launch handoff needs the deployment names and confirmation of setup.

| Where | Required configuration |
| --- | --- |
| Production Convex | Create an expiring fine-grained GitHub token restricted to `danielbuva/PictoChat` with repository **Issues write** permission. Store it as `GITHUB_ISSUES_TOKEN` only here. Add `PICTOCHAT_FEEDBACK_SECRET` for normal delivery. |
| Production Worker | Set `CONVEX_SITE_URL` to the production Convex HTTP actions origin. Set `PICTOCHAT_FEEDBACK_SECRET` to the matching production value. |
| Preview Worker and production Convex | Set a separate matching `PICTOCHAT_FEEDBACK_PREVIEW_SECRET`. Set `CONVEX_SITE_URL` on the preview Worker to the production HTTP actions origin. On production Convex set `PICTOCHAT_FEEDBACK_PREVIEW_EXPIRES_AT` to the agreed test window end as Unix milliseconds. |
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
