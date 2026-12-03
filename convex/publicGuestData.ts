import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";
import { findMember, hashCredential, lookupGuest } from "./model/guests";
import { limits } from "./model/limits";
import { PREFERENCE_LIMIT, REPORTS_PER_CASE, invalidateVisibility, rooms } from "./model/policy";

const REFERENCE_BATCH = 32;
const CASE_BATCH = 4;

export const erase = internalMutation({
  args: { credential: v.string() },
  returns: v.object({ guestId: v.union(v.id("guests"), v.null()) }),
  handler: async (ctx, { credential }) => {
    const guest = await lookupGuest(ctx, await hashCredential(credential));
    if (!guest) return { guestId: null };
    if (guest.deleted) return { guestId: guest._id };

    const member = await findMember(ctx, guest._id);
    if (member) await ctx.db.delete("members", member._id);
    const ownedPreferences = await ctx.db.query("preferences")
      .withIndex("by_guestId_and_targetGuestId", (q) => q.eq("guestId", guest._id))
      .take(PREFERENCE_LIMIT);
    for (const row of ownedPreferences) await ctx.db.delete("preferences", row._id);

    // The two room rings are the complete set of live drawings, at most 64 IDs each.
    for (const { id } of rooms) {
      const ring = await ctx.db.query("drawingRings").withIndex("by_room", (q) => q.eq("room", id)).unique();
      if (!ring) continue;
      const drawings = await Promise.all(ring.drawingIds.map((id) => ctx.db.get("drawings", id)));
      const remaining = [];
      for (const drawing of drawings) {
        if (!drawing) continue;
        if (drawing.authorId === guest._id) {
          await ctx.db.delete("drawings", drawing._id);
        } else {
          if (drawing.audience.includes(guest._id)) {
            await ctx.db.patch("drawings", drawing._id, { audience: drawing.audience.filter((id) => id !== guest._id) });
          }
          remaining.push(drawing._id);
        }
      }
      if (remaining.length !== ring.drawingIds.length) {
        await ctx.db.patch("drawingRings", ring._id, { drawingIds: remaining });
      }
    }

    await limits.reset(ctx, "join", { key: guest._id });
    await limits.reset(ctx, "send", { key: guest._id });
    await limits.reset(ctx, "report", { key: guest._id });
    await limits.reset(ctx, "preference", { key: guest._id });

    if (guest.suspendedUntil !== undefined && guest.suspendedUntil > Date.now()) {
      // Preserve only the existing revocation and its original deadline.
      await ctx.db.patch("guests", guest._id, { deleted: true, expiresAt: guest.suspendedUntil });
    } else {
      await ctx.db.delete("guests", guest._id);
    }

    await invalidateVisibility(ctx);
    await ctx.scheduler.runAfter(0, internal.publicGuestData.scrubReferences, {
      guestId: guest._id, cursor: null, casesDone: false,
    });
    return { guestId: guest._id };
  },
});

export const scrubReferences = internalMutation({
  args: { guestId: v.id("guests"), cursor: v.union(v.string(), v.null()), casesDone: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { guestId, cursor, casesDone }) => {
    const [preferences, reports] = await Promise.all([
      ctx.db.query("preferences").withIndex("by_targetGuestId", (q) => q.eq("targetGuestId", guestId)).take(REFERENCE_BATCH),
      ctx.db.query("reports").withIndex("by_reporterId", (q) => q.eq("reporterId", guestId)).take(REFERENCE_BATCH),
    ]);
    for (const row of preferences) await ctx.db.delete("preferences", row._id);
    for (const row of reports) await ctx.db.patch("reports", row._id, { reporterId: undefined });

    const cases = casesDone ? null : await ctx.db.query("moderationCases")
      .withIndex("by_targetGuestId", (q) => q.eq("targetGuestId", guestId))
      .paginate({ cursor, numItems: CASE_BATCH });
    for (const record of cases?.page ?? []) {
      const evidence = await ctx.db.query("reports")
        .withIndex("by_caseId", (q) => q.eq("caseId", record._id)).take(REPORTS_PER_CASE);
      for (const row of evidence) {
        await ctx.db.patch("reports", row._id, {
          nickname: undefined, color: undefined, drawing: undefined, drawingId: undefined,
        });
      }
    }
    const remainingCases = cases !== null && !cases.isDone;
    if (remainingCases || preferences.length === REFERENCE_BATCH || reports.length === REFERENCE_BATCH) {
      await ctx.scheduler.runAfter(0, internal.publicGuestData.scrubReferences, {
        guestId, cursor: cases?.continueCursor ?? cursor, casesDone: !remainingCases,
      });
    }
    return null;
  },
});
