import { v } from "convex/values";
import { parseClientMsg, sanitizeNickname, validColor } from "../shared/src/protocol";
import type { Id } from "./_generated/dataModel";
import { internalMutation, internalQuery } from "./_generated/server";
import {
  findMember,
  hashCredential,
  lookupGuest,
  requireEligibleGuest,
  requireGuest,
  requireMember,
} from "./model/guests";
import { limits } from "./model/limits";
import {
  DAY,
  DRAWING_RETENTION,
  DRAWINGS_PER_ROOM,
  GUEST_RETENTION,
  LEASE_DURATION,
  MAX_DRAWING_CHARS,
  ROOM_CAPACITY,
  RULES_VERSION,
  digestIsValid,
  drawing,
  fail,
  leaseIsValid,
  publicConfig,
  requirePublicEnabled,
  restoreMode,
  room,
} from "./model/policy";
import { canSeeDrawing, openCase } from "./model/visibility";
import { activeEnrollmentCooldown } from "./model/suspensions";

const memberArgs = { credential: v.string(), lease: v.string() };
const relayMember = v.object({ guestId: v.id("guests"), nickname: v.string(), color: v.number() });

export const visibilityRevision = internalQuery({
  args: {},
  returns: v.number(),
  handler: async (ctx) => {
    const config = await publicConfig(ctx);
    if (restoreMode() || process.env.PICTOCHAT_PUBLIC_ROOMS !== "true" || !config?.enabled) fail("disabled");
    return config.revision ?? 0;
  },
});

export const enroll = internalMutation({
  args: { credential: v.string(), cohort: v.string(), cohortKnown: v.optional(v.boolean()) },
  returns: v.id("guests"),
  handler: async (ctx, { credential, cohort, cohortKnown }) => {
    await requirePublicEnabled(ctx);
    if (!digestIsValid(cohort)) fail("bad_request");
    const now = Date.now();
    const credentialHash = await hashCredential(credential);
    const existing = await lookupGuest(ctx, credentialHash);
    if (existing) {
      requireEligibleGuest(existing, now);
      return existing._id;
    }
    if (cohortKnown === true && await activeEnrollmentCooldown(ctx, cohort, now)) fail("enrollment_cooldown");
    await limits.limit(ctx, "overallEnroll", { throws: true });
    // Fixed number of bucket keys bounds the rate limiter's long-lived state.
    await limits.limit(ctx, "enrollmentBucket", { key: cohort.slice(0, 3), throws: true });
    return ctx.db.insert("guests", { credentialHash, expiresAt: now + GUEST_RETENTION });
  },
});

export const join = internalMutation({
  args: {
    ...memberArgs,
    room,
    cohort: v.string(),
    cohortKnown: v.optional(v.boolean()),
    rulesVersion: v.number(),
    nickname: v.string(),
    color: v.number(),
  },
  returns: relayMember,
  handler: async (ctx, args) => {
    await requirePublicEnabled(ctx);
    const guest = await requireGuest(ctx, args.credential);
    const now = Date.now();
    requireEligibleGuest(guest, now);
    const nickname = sanitizeNickname(args.nickname);
    if (!nickname || !validColor(args.color) || !leaseIsValid(args.lease) || !digestIsValid(args.cohort)) {
      fail("bad_request");
    }
    if (args.rulesVersion !== RULES_VERSION) fail("rules_required");
    const existing = await findMember(ctx, guest._id);
    const currentRoom = existing?.room === args.room && existing.expiresAt > now;
    if (!currentRoom) {
      await limits.limit(ctx, "join", { key: guest._id, throws: true });
      const occupants = await ctx.db.query("members")
        .withIndex("by_room_and_expiresAt", (q) => q.eq("room", args.room).gt("expiresAt", now))
        .take(ROOM_CAPACITY);
      if (occupants.length >= ROOM_CAPACITY) fail("full");
    }
    const member = {
      guestId: guest._id,
      room: args.room,
      lease: args.lease,
      cohort: args.cohort,
      cohortKnown: args.cohortKnown,
      nickname,
      color: args.color,
      expiresAt: now + LEASE_DURATION,
    };
    if (existing) await ctx.db.replace("members", existing._id, member);
    else await ctx.db.insert("members", member);
    if (guest.expiresAt < now + GUEST_RETENTION - DAY) {
      await ctx.db.patch("guests", guest._id, { expiresAt: now + GUEST_RETENTION });
    }
    return { guestId: guest._id, nickname, color: args.color };
  },
});

export const heartbeat = internalMutation({
  args: memberArgs,
  returns: v.null(),
  handler: async (ctx, args) => {
    await requirePublicEnabled(ctx);
    const now = Date.now();
    const member = await requireMember(ctx, args.credential, args.lease, now);
    if (member.expiresAt < now + LEASE_DURATION / 2) {
      await ctx.db.patch("members", member._id, { expiresAt: now + LEASE_DURATION });
    }
    return null;
  },
});

export const leave = internalMutation({
  args: memberArgs,
  returns: v.null(),
  handler: async (ctx, args) => {
    const guest = await requireGuest(ctx, args.credential);
    const member = await findMember(ctx, guest._id);
    if (member?.lease === args.lease) await ctx.db.delete("members", member._id);
    return null;
  },
});

export const recordDrawing = internalMutation({
  args: { ...memberArgs, eventId: v.string(), drawing },
  returns: v.object({
    drawingId: v.id("drawings"),
    author: relayMember,
    audience: v.array(v.id("guests")),
    duplicate: v.boolean(),
    expiresAt: v.number(),
    evictedId: v.optional(v.id("drawings")),
  }),
  handler: async (ctx, args) => {
    await requirePublicEnabled(ctx);
    const now = Date.now();
    const sender = await requireMember(ctx, args.credential, args.lease, now);
    if (!leaseIsValid(args.eventId) || args.drawing.data.length > MAX_DRAWING_CHARS) fail("bad_drawing");
    const { w, h, data } = args.drawing;
    if (!parseClientMsg(JSON.stringify({ t: "send", id: args.eventId, w, h, data }))) fail("bad_drawing");

    const hold = await openCase(ctx, sender.room, sender.guestId);
    if (hold?.held) fail("held");
    const prior = await ctx.db.query("drawings")
      .withIndex("by_room_and_authorId_and_eventId", (q) =>
        q.eq("room", sender.room).eq("authorId", sender.guestId).eq("eventId", args.eventId))
      .unique();
    if (prior) {
      if (prior.expiresAt <= now) fail("expired");
      if (data !== prior.drawing.data || w !== prior.drawing.w || h !== prior.drawing.h) fail("conflict");
      return {
        drawingId: prior._id,
        author: { guestId: sender.guestId, nickname: prior.nickname, color: prior.color },
        audience: prior.audience,
        duplicate: true,
        expiresAt: prior.expiresAt,
      };
    }
    const removed = await ctx.db.query("drawingRemovals")
      .withIndex("by_room_and_authorId_and_eventId", (q) =>
        q.eq("room", sender.room).eq("authorId", sender.guestId).eq("eventId", args.eventId))
      .unique();
    if (removed) fail("drawing_removed");

    await limits.limit(ctx, "send", { key: sender.guestId, throws: true });
    const occupants = await ctx.db.query("members")
      .withIndex("by_room_and_expiresAt", (q) => q.eq("room", sender.room).gt("expiresAt", now))
      .take(ROOM_CAPACITY);
    const audience: Id<"guests">[] = [];
    for (const member of occupants) {
      if (await canSeeDrawing(ctx, member.guestId, sender.guestId)) audience.push(member.guestId);
    }
    const expiresAt = now + DRAWING_RETENTION;
    const drawingId = await ctx.db.insert("drawings", {
      room: sender.room,
      authorId: sender.guestId,
      eventId: args.eventId,
      nickname: sender.nickname,
      color: sender.color,
      audience,
      drawing: args.drawing,
      expiresAt,
    });
    const ring = await ctx.db.query("drawingRings").withIndex("by_room", (q) => q.eq("room", sender.room)).unique();
    let evictedId: Id<"drawings"> | undefined;
    if (!ring) {
      await ctx.db.insert("drawingRings", { room: sender.room, drawingIds: [drawingId] });
    } else {
      const [oldest] = ring.drawingIds;
      if (ring.drawingIds.length >= DRAWINGS_PER_ROOM) {
        evictedId = oldest;
        if (await ctx.db.get("drawings", oldest)) await ctx.db.delete("drawings", oldest);
        await ctx.db.patch("drawingRings", ring._id, { drawingIds: [...ring.drawingIds.slice(1), drawingId] });
      } else {
        await ctx.db.patch("drawingRings", ring._id, { drawingIds: [...ring.drawingIds, drawingId] });
      }
    }
    return {
      drawingId,
      author: { guestId: sender.guestId, nickname: sender.nickname, color: sender.color },
      audience,
      duplicate: false,
      expiresAt,
      evictedId,
    };
  },
});

export const replay = internalQuery({
  args: { ...memberArgs, now: v.number() },
  returns: v.array(v.object({ drawingId: v.id("drawings"), author: relayMember, drawing, expiresAt: v.number() })),
  handler: async (ctx, args) => {
    await requirePublicEnabled(ctx);
    const viewer = await requireMember(ctx, args.credential, args.lease, args.now);
    const ring = await ctx.db.query("drawingRings").withIndex("by_room", (q) => q.eq("room", viewer.room)).unique();
    if (!ring) return [];

    // Each ring contains at most 64 IDs. Apply audience and current safety settings before returning payloads.
    const entries = await Promise.all(ring.drawingIds.map((id) => ctx.db.get("drawings", id)));
    const available = entries.flatMap((entry) =>
      entry && entry.expiresAt > args.now && entry.audience.includes(viewer.guestId) ? [entry] : []);
    const authors = [...new Set(available.map((entry) => entry.authorId))];
    const eligibleAuthors = new Set(await Promise.all(authors.map(async (authorId) => {
      const [hold, author, eligible] = await Promise.all([
        openCase(ctx, viewer.room, authorId),
        ctx.db.get("guests", authorId),
        canSeeDrawing(ctx, viewer.guestId, authorId),
      ]);
      return eligible && !hold?.held && author && !author.deleted && (author.suspendedUntil ?? 0) <= args.now ? authorId : null;
    })));
    return available.flatMap((entry) => eligibleAuthors.has(entry.authorId) ? [{
      drawingId: entry._id,
      author: { guestId: entry.authorId, nickname: entry.nickname, color: entry.color },
      drawing: entry.drawing,
      expiresAt: entry.expiresAt,
    }] : []);
  },
});
