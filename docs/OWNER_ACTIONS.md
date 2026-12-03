# Owner actions

These are the account, third-party and physical access steps for PictoChat. Record completion or a non-secret identifier here. Put credentials in the named platform's environment settings. Keep implementation and local verification moving while these steps are pending.

## Physical hardware

- [ ] On a branch preview, run the phone checklist on a real iPhone with Safari and a real Android phone with Chrome. Record the preview commit or build URL, date, device and OS/browser versions, connection type, pass/fail, elapsed times where requested, and relevant observations in [DEVICE_CHECKLIST.md](DEVICE_CHECKLIST.md).
- [ ] Check the single-tap room join during connection, leaving the picker before connection, Wi-Fi/cellular handoff, and uninterrupted drawing in 3D and flat view on iPhone. Record any page movement or wrong-room join. [Specific steps](DEVICE_CHECKLIST.md#phones-and-tablets).
- [ ] Use the repository's own homebrew fixtures for the game checklist, and optionally play a personally owned game locally. Record only its workload class and timing, audio, controller and save results. Keep game names and files off shared reports. [Fixturing](../tests/fixtures/roms/README.md), [game checklist](DEVICE_CHECKLIST.md#game-emulation-once-integrated).
- [ ] Measure the original DS and DS Lite stable open stops, and the full end of free travel on all four models. Record model code, hinge condition, three readings per position, tool resolution and spread. Nintendo documents the DSi and DSi XL stable stops. [Published angles and physical measurement method](HARDWARE.md#hinge-stops-and-travel).

## Convex deployment

- [ ] For hosted staging and recovery checks, grant project-scoped access to PictoChat in an owner-controlled Convex team. Record the project and deployment names and their public URLs. The transport comparison already ran without credentials on an anonymous local backend. [Local comparison](TRANSPORT_PROBE.md).
- [ ] Set a project-scoped preview deploy key as CONVEX_DEPLOY_KEY in the preview build environment. Set a separately scoped production deploy key of the same name in the production build environment, with permission to deploy to the PictoChat production deployment. This separates PR branch data from production. [Convex deploy keys](https://docs.convex.dev/cli/deploy-key-types), [multiple deployments](https://docs.convex.dev/production/multiple-deployments).
- [ ] Before production, ensure the release operator has permission to create and verify a backup and test restore on a disposable deployment. Record the backup schedule, recovery checkpoint and operator in the deployment runbook. [Convex backup and restore](https://docs.convex.dev/database/backup-restore).

## Hosting and public moderation

- [ ] Confirm the production operator’s public name and a private contact method for privacy and safety requests. Confirm the selected host’s access-log retention and where production report data is kept. Record the non-secret contact and retention details here so the privacy notice can describe the deployed service. [Privacy draft](../client/public/legal/privacy.html).
- [ ] Grant app-scoped access to the staging and production host when ready. Fly is the current candidate for the single always-on relay. Its personal Free plan has a $5 recurring allowance with a payment card. Crossing it can trigger billing for the full month. If using Fly, confirm acceptable overage exposure, record the organization, app names and HTTPS URLs, and set distinct short-lived app tokens as `FLY_API_TOKEN` in the corresponding release environments. Keep production bound to `main` and preview to trusted branches. [Host setup](DEPLOYMENT.md#owner-setup-after-fly-is-selected), [Fly Free plan](https://docs.fly.io/about/free-plan).
- [ ] Before public rooms are enabled, confirm the intended age policy and provide the private safety contact. Designate the person or team who will review reports, state their response expectations and grant scoped access. Verify that the operator receives a test report, can review its evidence, and can apply and reverse a decision. [Public room rules](../client/public/legal/terms.html#public-rooms), [v1 requirements](V1_GOAL.md#communication), [networking safeguards](NETWORKING.md#private-vs-public-sessions).

## GitHub issue submission

- [ ] When the Convex bug-report action is ready, create a fine-grained personal access token restricted to danielbuva/PictoChat with repository Issues read/write permission and an expiration. Set it in Convex deployment environment variables under the key named by the implementation, expected GITHUB_ISSUES_TOKEN. Use a development/preview credential only if it has a separate test target. Complete this step before live issue submission is enabled. [GitHub create issue permission](https://docs.github.com/en/rest/issues/issues#create-an-issue), [Convex environment variables](https://docs.convex.dev/production/environment-variables).

## RetroAchievements

- [ ] If direct requests from the browser require supported origin or client identification changes, contact RetroAchievements support about the intended deployment origin, casual-only integration, direct token flow and unique PictoChat client identity. Ask which endpoints and browser request headers are supported. Supply the public project/demo URL when available. Keep raw ROMs, saves and authenticating credentials local. [Official emulator integration guide](https://github.com/RetroAchievements/rcheevos/wiki/rc_client-integration).
- [ ] After the first public release has been available for at least six months and the compliance checklist is met, send RAdmin an on-site direct message requesting hardcore review. Include the release date, public URL, client identity/version and compliance evidence. Record written approval before enabling hardcore mode. Hardcore is deferred beyond v1.0. [Hardcore requirements and contact](https://docs.retroachievements.org/general/hardcore-compliance-requirements.html).
