# Deployment and rollback

The tracked [Fly configuration](../fly.toml) is a candidate for serving the
production client and the WebSocket relay on one origin. The local transport
comparison retained the Node relay and uses Convex for persistent state. Hosting
awaits operator access, internet latency and cost verification. Production deploys from `main` after the [v1.0 gates](V1_GOAL.md#release-gates)
pass. Branch builds use a separate preview app and backend deployment.

## Fly cost and capacity

As of 2026-12-03, Fly's Free plan applies to the owner's one-member personal
organization. Adding a card includes $5 of usage each month. Exhausting the
allowance automatically moves the organization to Pay As You Go, removes that
month's credit, and bills the entire month at standard rates. The plan allows
three Machines across all apps. Preview and production both count toward the allowance.
[Fly Free plan](https://docs.fly.io/about/free-plan)

The tracked candidate uses a single always-on `shared-cpu-1x` Machine with
256 MB in `ams` per environment. The published 30-day price for that size
starts at $2.19 in Fly's lowest-priced regions. Use the calculator for `ams`
and add expected outbound traffic at the Europe rate of $0.02/GB. Review the
personal organization's existing usage and the combined preview and production
estimate in Billing before provisioning. [Resource pricing](https://docs.fly.io/about/pricing) · [Pricing calculator](https://fly.io/calculator/)

The relay holds sessions in one process. Use `--ha=false` to avoid creating a
second Machine on the first deploy, and check the Machine count on every release.
The existing Node server speaks HTTP/1.1 behind the Fly TLS edge. The public
release check verifies HTTP/2 at the edge and a separate secure WebSocket upgrade.
The server supplies its own precompressed files and security and cache headers.
[Deploy CLI](https://docs.fly.io/flyctl/cmd/fly_deploy) · [Fly edge HTTP/2](https://community.fly.io/t/http-2-from-fly-proxy-to-an-app-is-now-supported-with-http-handler/16344) · [Compression at the edge](https://docs.fly.io/reference/content-encoding)

## Owner setup after Fly is selected

The owner confirms the personal organization plan, the payment method and
acceptance of Fly's automatic billing behavior. Record the organization's slug,
the app names and the HTTPS origins in [owner actions](OWNER_ACTIONS.md). Run the
following in the owner's Fly CLI session once access and provisioning are approved.

```sh
fly apps create "$FLY_PREVIEW_APP" --org "$FLY_ORG"
fly apps create "$FLY_PRODUCTION_APP" --org "$FLY_ORG"
fly tokens create deploy --app "$FLY_PREVIEW_APP" --name pictochat-preview --expiry 48h
fly tokens create deploy --app "$FLY_PRODUCTION_APP" --name pictochat-production --expiry 48h
```

Reuse the owner's existing apps where available. The token commands print a
secret including the `FlyV1` prefix. Put the complete preview value in the
`preview` environment's `FLY_API_TOKEN` secret and the production value in the
`production` environment's separate secret if the owner later enables trusted
GitHub deployment jobs. In the repository's Settings → Environments, restrict
production deployments to `main` and previews to reviewed branch refs. For
manual deployment, supply the app-scoped token to the release operator through
the owner's secret manager. Use a duration that covers the authorized release
window and rotate it before expiry. The origin smoke needs no Fly credential.
Keep these credentials out of untrusted pull-request jobs, build output and
repository files. [Create apps](https://docs.fly.io/flyctl/cmd/fly_apps_create) · [Fly token scopes](https://docs.fly.io/security/tokens) · [Deploy token CLI](https://docs.fly.io/flyctl/cmd/fly_tokens_create_deploy) · [GitHub environment credentials](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)

Keep preview and production Convex settings and secrets separate as listed in
[owner actions](OWNER_ACTIONS.md#convex-deployment). The repository's relay
candidate uses a same-origin socket. Set the selected frontend's exact origin
in `ALLOWED_ORIGINS` and configure its `VITE_WS_URL` and `WS_CONNECT_URL` only
if the transport decision moves the relay to a separate origin.

## Preflight and deploy

Run the release gates on the exact commit being tested. A local smoke check
uses the normal production build and explicitly labels HTTP/1.1 loopback.

```sh
npm ci
npm run build
PORT=9006 npm start
```

In another terminal from the same checkout, run the smoke check.

```sh
node scripts/check-release.mjs --loopback --expect-private-only http://127.0.0.1:9006
```

The check verifies `/health`, the literal inline preload CSP hash, the worker's
scope and revalidation headers, and that the worker's manifest matches the
served document and entry script. It compares Brotli and gzip entry bytes
against the identity response and checks the same encoding and immutable cache
policy for the default model's mesh using HEAD. Two synthetic peers join a
fresh private session, exchange one drawing, verify the sender's acknowledgement,
and leave. A separate synthetic browser origin must be rejected by private chat,
feedback preparation and guest erasure. The private-only check also requires
public discovery and its WebSocket to stay closed. The probe only connects to the
target app. It prints the cache release ID and content sizes for the release record.

For an authorized Fly preview, select the preview app and run the following
from the verified branch checkout. For production, use the verified `main`
checkout and set `FLY_APP` and `FLY_ORIGIN` to the production values. Record the
commit, configuration, selected origin and previous good image digest before
issuing the deploy command. Confirm exactly one Machine is running after deploy.

```sh
fly releases --app "$FLY_APP" --image
fly deploy --app "$FLY_APP" --config fly.toml --ha=false --strategy rolling
fly machine list --app "$FLY_APP"
node scripts/check-release.mjs --expect-private-only "$FLY_ORIGIN"
```

The hosted smoke verifies a valid TLS certificate and actual HTTP/2 negotiation.
Keep the private-only expectation for default deployments. An authorized
public-room staging deployment uses the public-room checks below.
After preview smoke passes, use the [device checklist](DEVICE_CHECKLIST.md) and
record the deployment URL, commit and checks. A failed smoke or unexpected
Machine count leaves that release unverified. [Fly deploy](https://docs.fly.io/launch/deploy) · [List releases](https://docs.fly.io/flyctl/cmd/fly_releases) · [List Machines](https://docs.fly.io/flyctl/cmd/fly_machine_list)

### Public rooms preview

The Dockerfile defaults the browser build to closed public-room discovery. An
authorized preview can package the public-room UI using the non-secret build
argument. [Fly build arguments](https://docs.fly.io/flyctl/cmd/fly_deploy) ·
[Docker build variables](https://docs.docker.com/build/building/variables/)

```sh
fly deploy --build-arg VITE_PUBLIC_ROOMS=true --app "$FLY_PREVIEW_APP" --config fly.toml --ha=false --strategy rolling
```

The public-room UI appears after the same-origin relay returns enabled rooms.
Configure the isolated Fly app at runtime with `PICTOCHAT_PUBLIC_RELAY=true`,
`CONVEX_SITE_URL`, `PICTOCHAT_RELAY_SECRET`, and `PICTOCHAT_COHORT_KEY`. The
preview Convex deployment also requires its matching relay secret,
`PICTOCHAT_PUBLIC_ROOMS=true`, and the internal `moderation:setEnabled` gate.
Keep the gates closed until the preview's [public-room launch
checks](../convex/README.md#review-and-retention) pass. Set secrets in the
runtime environments. [Owner actions](OWNER_ACTIONS.md#hosting-and-public-moderation)

The container packaging CI job checks that only the opt-in image contains the
public-room panel and runs the loopback release smoke against both images.

## Rollback drill

On preview, deploy two verified commits. Record the working release's client
cache ID, the digest-qualified image from `fly releases --image`, and the exact
`fly.toml` from that verified checkout. Verify the newer release, then redeploy
the recorded working image with its corresponding configuration file.

```sh
fly deploy --app "$FLY_APP" --config "$FLY_GOOD_CONFIG" --image "$FLY_GOOD_IMAGE" --ha=false --strategy rolling
fly machine list --app "$FLY_APP"
node scripts/check-release.mjs "$FLY_ORIGIN"
```

Confirm the smoke prints the previous cache ID, inspect a fresh browser load and
repeat the offline update check in an existing browser profile. Close all old
PictoChat tabs and installed app windows if an update is waiting. A single
Machine restart disconnects users and clears the relay's in-memory chat state.
Existing app credentials and live Convex data have their own recovery steps.
Validate those separately when a release changes them. [Restoring an earlier Fly image](https://docs.fly.io/blueprints/using-the-fly-docker-registry/) · [Offline versioning](ARCHITECTURE.md#offline-builds-and-security-headers)

Before production releases that change Convex state, record a manual backup and
verify restoring into a disposable deployment on the same team. Check expected
tables and moderation actions with synthetic data. Record backup time, the code
revision and environment variable names separately. The Convex Free and Starter
plans keep up to two manual backups per deployment for up to seven days.
Periodic backups require Pro. Production data restoration replaces existing
data. It calls for the operator's explicit approval, a fresh checkpoint, and
reapplying the verified deployment code and environment settings as needed.
The [Convex recovery runbook](CONVEX_RECOVERY.md) has the verified local
rehearsal, recovery gates and procedure for prior guest deletions.

## Verification status

The `b33774a` build passed HTTP/1.1 loopback and the same checks through a
local HTTPS proxy with a temporary trusted certificate. The proxy negotiated
HTTP/2 and opened secure WebSockets to the Node relay. It served the manifest
as 396 B identity, 206 B Brotli and 233 B gzip with identical decoded content.
[Local HTTPS receipt](benchmarks/release-loopback-h2-b33774a.json)
The local rollback rehearsal replaced build `b9d24f9` (cache ID
`7ead8a466417554701b2b4a2`) with `8639e41` (`3af1ec33d4be3ea423ff8e51`), then
restored `b9d24f9`. The expected cache ID and private chat passed at each step.

The follow-up served `f9a2403` → `ad412ee` → `f9a2403` behind one loopback
origin. Chromium and WebKit verified the original entry and stylesheet
while two open tabs held the previous worker. After the last tab closed,
each browser reopened offline with the expected cache and matching asset
hashes. The two guests exchanged 12 matching pointer-drawn messages across
the initial, deploy and rollback stages. [Local rehearsal trace](benchmarks/rollback-loopback-ad412ee.json)

The normal `30a2199` build repeated the release smoke on direct HTTP/1.1 and
through the loopback HTTPS proxy. The proxy negotiated HTTP/2 and opened a
secure WebSocket to the relay. Both runs verified the worker version and
literal preload hash, both compressed entry encodings, peer delivery,
origin rejection and closed public routes. [Local HTTP receipt](benchmarks/release-loopback-30a2199.json) · [Local HTTPS receipt](benchmarks/release-loopback-h2-30a2199.json)

The `95a48a8` touch and startup build and the `0a1a7ce` Games focus build
both passed the same HTTPS/HTTP/2 and secure WebSocket smoke with their
matching worker version and preload hash. The `aa7a2d4` compact Controls
build, `61b7a5b` short Controls status build and `0fff5ab` keyboard focus
update passed the same smoke. [Touch and startup receipt](benchmarks/release-loopback-h2-95a48a8.json) · [Games focus receipt](benchmarks/release-loopback-h2-0a1a7ce.json) · [Latest Controls receipt](benchmarks/release-loopback-h2-0fff5ab.json)

The `68f094c` roster, display-light and packed-font build also passed the
same proxy smoke. Its service worker version, inline preload hash and
compressed entry matched the current distribution. [Latest HTTPS receipt](benchmarks/release-loopback-h2-68f094c.json)

Chromium and desktop WebKit also reopened and played a cached homebrew
cartridge after a loopback deployment and rollback through the same
origin. With the relay stopped at each stage, fresh offline tabs
recovered both save generations and committed a new one. [Offline game rollback](benchmarks/offline-save-rollback-92cfa87.json)

The repeat from `6af4573` to `68f094c` and back verified the new packed-font
shell and all ten cached emulator and runtime files. Both browsers restored
two checksummed generations before each offline launch and advanced them
from 2/1 to 3/2 to 4/3. Each fresh tab opened with the origin stopped.
[Latest offline rollback](benchmarks/offline-save-rollback-68f094c.json)

Public TLS, edge headers and ALPN, the hosted rollback drill and hosted Convex
recovery await the selected host and owner access. Hosted CI passed both
container variants for `ad412ee`. [Container verification](https://github.com/danielbuva/PictoChat/actions/runs/47273034708/job/144840008572)
