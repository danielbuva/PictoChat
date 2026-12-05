import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { DAY } from "./policy";

export async function enqueueAlert(ctx: MutationCtx, caseId: Id<"moderationCases">, childSafety: boolean, now: number) {
  if (childSafety) {
    await ctx.db.insert("moderationAlerts", { caseId, kind: "child_safety", count: 1, dueAt: now, availableAt: now });
    return;
  }
  const dueAt = (Math.floor(now / DAY) + 1) * DAY;
  const digest = await ctx.db.query("moderationAlerts")
    .withIndex("by_kind_and_dueAt", (q) => q.eq("kind", "digest").eq("dueAt", dueAt)).unique();
  if (digest) await ctx.db.patch("moderationAlerts", digest._id, { count: digest.count + 1 });
  else await ctx.db.insert("moderationAlerts", { kind: "digest", count: 1, dueAt, availableAt: dueAt });
}
