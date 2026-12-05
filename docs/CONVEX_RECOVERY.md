# Convex recovery

## Local rehearsal

Run the rehearsal from the repository after installing the locked dependencies.

```sh
npm ci
node scripts/rehearse-convex-recovery.mjs
```

The script creates fresh source and destination directories with distinct
loopback ports. It starts Convex in anonymous local mode, generates separate
relay credentials, and strips inherited Convex environment variables from
each CLI process. It runs `convex export --include-file-storage --path` on
the source and `convex import --replace-all --yes` only on the disposable
destination. The temporary directories and ZIP are removed when the test
finishes. [Convex anonymous deployments](https://docs.convex.dev/cli/agent-mode) · [Export reference](https://docs.convex.dev/cli/reference/export) · [Import reference](https://docs.convex.dev/cli/reference/import)

On December 3, 2026, the rehearsal restored synthetic guest, room,
preference, drawing, report and moderation state across all ten public-chat
tables, including suspension records and drawing removals. It verified the
original document IDs, timestamps and table references, and compared the
populated rate-limiter component counters. It
replaced a destination-only config row and confirmed that each deployment kept
its own relay credential. The storage export option was included. The fixture
contained no files in Convex storage.

The test exported a snapshot, erased a guest on the source, and imported the
earlier snapshot into the destination. The older backup restored the erased
guest's records and the source's enabled policy row. Public access stayed
closed, including credential-scoped preferences and normal erasure. Operator
replay removed the guest, lease, drawings and identifying report fields.
Unrelated preferences and case history survived. With the recovery fence
briefly cleared after verification, the erased credential stayed invalid and
the surviving guest's saved preference still loaded. Public room discovery
stayed closed throughout.

## Hosted procedure

1. Get approval from the deployment owner. Record the incident owner,
   destination and source names, snapshot timestamp, code revision and
   deployment environment variable names. Take a fresh checkpoint of the
   current state before replacing it. Preserve secrets in the approved
   secret store. Keep downloaded backups in restricted storage and apply
   their own expiry. [Convex backup and restore](https://docs.convex.dev/database/backup-restore)
2. Take the affected public relay out of service and drain active sessions
   and requests. Pin the recovery target to the reviewed application revision
   with the recovery functions. Keep the target away from public traffic.
   Set `DUALSCREEN_RESTORE_MODE=true` and `DUALSCREEN_PUBLIC_ROOMS=false` on
   the target before importing, and keep `DUALSCREEN_PUBLIC_RELAY` off. Recovery
   mode fences public access through the Convex API as well as relay-backed
   operations. Route new deletion requests to the operator's private support
   channel during the freeze. Environment and code changes belong to the
   selected deployment. [Convex deployment environments](https://docs.convex.dev/production/multiple-deployments)
3. Resolve the deletion inventory before reconnecting public traffic. Use
   an independently preserved, authoritative list of erased guest IDs,
   including erasures after the snapshot and any privacy cleanup that could
   still have been scheduled when it was taken. Use an approved retained
   record of post-snapshot reports and decisions to reconcile active holds,
   suspensions, and enrollment cooldowns with their original deadlines. The
   inventory uses opaque guest IDs,
   timestamps and scope, never guest capability values or reported drawings.
   The app currently has no independent erasure journal. If coverage cannot
   be established, keep public access closed. An isolated older snapshot can
   still be examined by authorized recovery operators. [Convex backup contents](https://docs.convex.dev/database/backup-restore#what-does-the-backup-not-contain)
4. Restore the approved checkpoint to the verified destination. Confirm
   discovery is empty and the destination retained its environment fence and
   own credentials. A backup restores the persisted `publicConfig` row, so
   explicitly run `moderation:setEnabled` with `{"enabled":false}` after
   import. The archive carries data. Restore reviewed code and environment
   configuration separately. [Convex restore behavior](https://docs.convex.dev/database/backup-restore#restoring-from-backup)
5. Reapply every verified erasure with the internal operator function
   `publicGuestData:reapplyErasure` and an argument of
   `{"guestId":"<verified archived ID>"}`. Use the explicit destination
   selector on each command. It accepts one ID per call and requires recovery
   mode plus both public flags closed. Reapplying an already missing guest
   restarts the bounded reference cleanup, which matters because backups do
   not carry scheduled work. Keep the fence while cleanup runs. [Convex CLI deployment selection](https://docs.convex.dev/cli/reference/run)
6. Verify each erased guest's leases, drawings and preference links are gone,
   their IDs are removed from drawing audience lists and reporter links, and
   report copies no longer include their nickname, colour or drawing. Confirm
   retained cases still have their original reasons, expiry and applicable
   suspension deadline. An unexpired credential-scoped suspension can retain
   its digest until that deadline. Compare unaffected rows and validate the
   retention job and moderator queue on the recovered target. Keep the launch
   gates off if any check or post-snapshot safety decision remains unresolved.
7. Once the owner signs off, remove the recovery fence and verify the erased
   credentials cannot load guest data. Leave both public room gates closed
   while validating the recovered service. Enable public access separately
   after the published safety requirements are satisfied.
   [Public chat release gates](../convex/README.md#review-and-retention)

The local rehearsal does not establish hosted backup permissions, regional or
downloaded-copy retention, a production deletion inventory, or an achievable
recovery time at production volume. Verify the backup schedule, archive
retention, scoped operator access, incident contact, budget and recovery
checkpoint on the owner-controlled team. The Convex dashboard retains manual
backups for seven days and allows two per deployment on Free and Starter.
Scheduled backup support requires Pro. [Convex backup plans](https://docs.convex.dev/database/backup-restore) · [Convex usage limits](https://docs.convex.dev/production/state/limits)
