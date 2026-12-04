# Owner actions

<a id="needed-for-launch"></a>

## Needed for v1 launch

1. <a id="hosting-and-public-moderation"></a>**Cloudflare.** The owner has set `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` in GitHub Actions. Confirm the intended Free account, preview and production Worker origins, and who can approve deployments. A custom domain is optional. [Deploy steps](LAUNCH.md#2-deploy-and-verify-the-private-preview) · [Cloudflare GitHub Actions setup](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/)
2. <a id="convex-deployment"></a>**Convex.** Identify the PictoChat project and preview and production deployment names. Grant project-scoped access and put each `CONVEX_DEPLOY_KEY` in its protected environment. Keep public rooms, hosted sync and GitHub delivery disabled. [Deploy key scopes](https://docs.convex.dev/cli/deploy-key-types) · [Launch commands](LAUNCH.md)
3. **Operator and retention.** Daniel Valdecantos and `daniel.valdecantos+pictochat@gmail.com` appear in Privacy and Terms. Confirm the log policy on preview. Verify invocation logs are off, URL query strings are redacted and report logs retain no raw invite queries, credentials, drawing contents, game data or IP addresses. Confirm the documented Workers Logs retention of up to seven days. SQLite recovery has its own 30-day window. [Privacy](../client/public/legal/privacy.html) · [Hosted log checks](LAUNCH.md#2-deploy-and-verify-the-private-preview)
4. **Preview phones.** Once the cross-network chat check passes, run iPhone Safari and Android Chrome on the same preview revision and send an approve or hold decision. [Phone checklist](DEVICE_CHECKLIST.md#before-approving-the-v1-preview)

### Cloudflare permissions

If a new account is needed, create it on Workers Free. Limit the GitHub token to the selected account. Grant **Workers Scripts Edit** (Workers Scripts Write in the API) for code, assets and Durable Object migrations. The assets upload endpoint accepts that permission. Add **Account Settings Read** only if Wrangler needs to read account settings. A granular per-Worker Editor can update existing Workers. If the granular role cannot create the two Workers, the account owner can create them with Workers product Admin. If attaching a custom domain, the attaching operator needs Workers product Editor and **Workers Routes Write** on that zone. Keep the routine deployment token scoped to the Worker account. [Worker roles](https://developers.cloudflare.com/workers/authorization/workers/) · [Script upload](https://developers.cloudflare.com/api/resources/workers/subresources/scripts/methods/update/) · [Asset upload](https://developers.cloudflare.com/api/resources/workers/subresources/scripts/subresources/assets/subresources/upload/methods/create/) · [Custom domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)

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

### GitHub issue submission

The private launch leaves the `VITE_GITHUB_FEEDBACK` build gate and the `PICTOCHAT_FEEDBACK_SUBMISSION` relay gate off. Local report copying and downloads work on-device.

- [ ] Create an expiring fine-grained token restricted to `danielbuva/PictoChat` with repository Issues write permission. Set it as `GITHUB_ISSUES_TOKEN` in the production Convex deployment only. Leave it unset in previews because the destination is the public repository. Record only the token's non-secret name and expiration. [GitHub permission](https://docs.github.com/en/rest/issues/issues#create-an-issue), [Convex environment variables](https://docs.convex.dev/production/environment-variables).
- [ ] Generate a new random 32-byte secret as 64 lowercase hex characters. Set the same value as `PICTOCHAT_FEEDBACK_SECRET` in the production relay and Convex. Keep it distinct from the public chat relay and cohort secrets. The relay also needs its existing `CONVEX_SITE_URL` and the correct origin and trusted-proxy settings. Record confirmation that the settings are in place without recording the values. [Feedback setup](FEEDBACK.md#relay-and-github).

### RetroAchievements

- [ ] Confirm the direct browser integration with RetroAchievements support for the chosen public origin. Ask for the supported token and game-identification endpoints, the required allowed origins and headers, and how a browser should send the unique PictoChat client identity. Specify casual-only use and provide the public project or preview URL. A synthetic, unauthenticated probe on 2026-12-03 found no CORS permission on the current emulator endpoint responses. Keep raw ROMs, saves and authenticating credentials local. [Official emulator integration guide](https://github.com/RetroAchievements/rcheevos/wiki/rc_client-integration#user-agent-header).
- [ ] After the first public release has been available for at least six months and the compliance checklist is met, send RAdmin an on-site direct message requesting hardcore review. Include the release date, public URL, client identity/version and compliance evidence. Record written approval before enabling hardcore mode. Hardcore is deferred beyond v1.0. [Hardcore requirements and contact](https://docs.retroachievements.org/general/hardcore-compliance-requirements.html).
