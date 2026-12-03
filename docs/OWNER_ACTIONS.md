# Owner actions

These are the account, third-party and physical access steps for PictoChat. Record completion or a non-secret identifier here. Put credentials in the named platform's environment settings. Keep implementation and local verification moving while these steps are pending.

## Physical hardware

- [ ] On a branch preview, run the phone checklist on a real iPhone with Safari and a real Android phone with Chrome. Record the preview commit or build URL, date, device and OS/browser versions, connection type, pass/fail, elapsed times where requested, and relevant observations in [DEVICE_CHECKLIST.md](DEVICE_CHECKLIST.md).
- [ ] Check the single-tap room join during connection, leaving the picker before connection, Wi-Fi/cellular handoff, and uninterrupted drawing in 3D and flat view on iPhone. Record any page movement or wrong-room join. [Specific steps](DEVICE_CHECKLIST.md#phones-and-tablets).
- [ ] Use the repository's own homebrew fixtures for the game checklist, and optionally play a personally owned game locally. Record only its workload class and timing, audio, controller and save results. Keep game names and files off shared reports. [Fixturing](../tests/fixtures/roms/README.md), [game checklist](DEVICE_CHECKLIST.md#game-emulation-once-integrated).
- [ ] If original DS hardware is available, measure or confirm each stable open-lid angle and full travel for the original DS, DS Lite, DSi and DSi XL. Record model revision, angle in degrees, measurement uncertainty and method. Provide public manual references if available. The [model data](../client/src/hardware/models/dimensions.ts) labels the play detents as estimates.

## Convex deployment

- [ ] Once a hosted project is needed for the comparison or deploy, grant access to the PictoChat project in an owner-controlled Convex team. Share the project/deployment names and public URLs. Where the project already exists and access is present, record the existing project details.
- [ ] Set a project-scoped preview deploy key as CONVEX_DEPLOY_KEY in the preview build environment. Set a separately scoped production deploy key of the same name in the production build environment, with permission to deploy to the PictoChat production deployment. This separates PR branch data from production. [Convex deploy keys](https://docs.convex.dev/cli/deploy-key-types), [multiple deployments](https://docs.convex.dev/production/multiple-deployments).
- [ ] Before production, ensure the release operator has permission to create and verify a backup and test restore on a disposable deployment. Record the backup schedule, recovery checkpoint and operator in the deployment runbook. [Convex backup and restore](https://docs.convex.dev/database/backup-restore).

## Hosting and public moderation

- [ ] Confirm the production operator’s public name and a private contact method for privacy and safety requests. Confirm the selected host’s access-log retention and where production report data is kept. Record the non-secret contact and retention details here so the privacy notice can describe the deployed service. [Privacy draft](../client/public/legal/privacy.html).
- [ ] After the transport comparison, grant project-scoped access to the selected preview/production host if the existing connected account lacks access. Link only danielbuva/PictoChat, configure preview for feature branches and production for main after the gates pass, and record the host project identifier and HTTPS URLs. The tracked Fly configuration is a relay candidate. A custom domain is optional. [Hosting baseline](ARCHITECTURE.md#deployment).
- [ ] Before public rooms are enabled, designate the person or team who will review reports, record their response expectations and grant the scoped moderation role in the applicable deployment. Verify that the real operator can read the queue and act. This applies to opt-in public rooms. [Public room requirements](V1_GOAL.md#communication), [networking safeguards](NETWORKING.md#private-vs-public-sessions).

## GitHub issue submission

- [ ] When the Convex bug-report action is ready, create a fine-grained personal access token restricted to danielbuva/PictoChat with repository Issues read/write permission and an expiration. Set it in Convex deployment environment variables under the key named by the implementation, expected GITHUB_ISSUES_TOKEN. Use a development/preview credential only if it has a separate test target. Complete this step before live issue submission is enabled. [GitHub create issue permission](https://docs.github.com/en/rest/issues/issues#create-an-issue), [Convex environment variables](https://docs.convex.dev/production/environment-variables).

## RetroAchievements

- [ ] If direct requests from the browser require supported origin or client identification changes, contact RetroAchievements support about the intended deployment origin, casual-only integration, direct token flow and unique PictoChat client identity. Ask which endpoints and browser request headers are supported. Supply the public project/demo URL when available. Keep raw ROMs, saves and authenticating credentials local. [Official emulator integration guide](https://github.com/RetroAchievements/rcheevos/wiki/rc_client-integration).
- [ ] After the first public release has been available for at least six months and the compliance checklist is met, send RAdmin an on-site direct message requesting hardcore review. Include the release date, public URL, client identity/version and compliance evidence. Record written approval before enabling hardcore mode. Hardcore is deferred beyond v1.0. [Hardcore requirements and contact](https://docs.retroachievements.org/general/hardcore-compliance-requirements.html).
