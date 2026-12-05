import { register } from "@convex-dev/rate-limiter/test";
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../../convex/_generated/api";
import { decayedStrikes, hasIndependentConsensus, penaltyForStrike } from "../../convex/model/enforcement";
import { DAY, DRAWING_RETENTION, ENROLLMENT_COOLDOWN, FRESH_DEVICE_COOLDOWN, HOUR, LEASE_DURATION, MINUTE, REPORT_WINDOW, ROOM_CAPACITY, RULES_VERSION, STRIKE_DECAY } from "../../convex/model/policy";
import schema from "../../convex/schema";
import { createBitmap, encodeBitmap } from "../../shared/src/bitmap";

const modules = import.meta.glob("../../convex/**/*.{js,ts}");
const lobby = "public:lobby";
const sketch = "public:sketch";
const hex = (number: number) => number.toString(16).padStart(64, "0");
const uuid = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, "0")}`;
const drawing = { w: 228, h: 16, data: encodeBitmap(createBitmap(228, 16)) };

function setup() {
  const t = convexTest(schema, modules);
  register(t);
  return t;
}

async function start() {
  vi.stubEnv("DUALSCREEN_PUBLIC_ROOMS", "true");
  const t = setup();
  await t.mutation(internal.moderation.setEnabled, { enabled: true });
  return t;
}

async function guest(t: ReturnType<typeof setup>, n: number, room: typeof lobby | typeof sketch = lobby, group = n) {
  const credential = hex(n);
  const cohort = group.toString(16).padStart(3, "0").padEnd(64, "0");
  const member = { credential, lease: uuid(n) };
  const guestId = await t.mutation(internal.relay.enroll, { credential, cohort });
  await t.run((ctx) => ctx.db.patch("guests", guestId, { createdAt: Date.now() - FRESH_DEVICE_COOLDOWN }));
  await t.mutation(internal.relay.join, { ...member, cohort, cohortKnown: true, room, nickname: `Guest ${n}`, color: 1, rulesVersion: RULES_VERSION });
  return { guestId, member, cohort };
}

async function priorityQueue(t: ReturnType<typeof setup>, priority: "immediate" | "digest" | "low") {
  return (await t.query(internal.moderation.queue, { status: "open", priority, paginationOpts: { numItems: 10, cursor: null } })).page;
}

async function caseQueue(t: ReturnType<typeof setup>, status: "open" | "restored" | "suspended" | "reversed" = "open") {
  return (await t.query(internal.moderation.queue, { status, paginationOpts: { numItems: 10, cursor: null } })).page;
}

describe("public moderation", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it("rolls back enrollment and its quota when a public room is full", async () => {
    const t = await start();
    await t.run(async (ctx) => {
      for (let n = 1; n <= ROOM_CAPACITY; n++) {
        const expiresAt = Date.now() + LEASE_DURATION;
        const guestId = await ctx.db.insert("guests", { credentialHash: hex(n), expiresAt });
        await ctx.db.insert("members", {
          guestId, room: lobby, generation: 0, lease: uuid(n), cohort: hex(n), nickname: `Guest ${n}`, color: 0, expiresAt,
        });
      }
    });
    const entrant = { lease: uuid(99), cohort: "f".repeat(64), cohortKnown: true,
      room: lobby, nickname: "New guest", color: 0, rulesVersion: RULES_VERSION, enroll: true };

    for (let n = 0; n < 4; n++) {
      await expect(t.mutation(internal.relay.join, { ...entrant, credential: hex(100 + n) })).rejects.toThrow("full");
    }
    expect(await t.run((ctx) => ctx.db.query("guests").take(ROOM_CAPACITY + 1))).toHaveLength(ROOM_CAPACITY);
    await expect(t.mutation(internal.relay.join, { ...entrant, credential: hex(104), room: sketch }))
      .resolves.toMatchObject({ nickname: entrant.nickname });
  });

  it("renews a lease even when the heartbeat arrives just before its half-life", async () => {
    const t = await start();
    const { member } = await guest(t, 1);
    const lease = await t.run((ctx) => ctx.db.query("members").unique());

    vi.setSystemTime(lease!.expiresAt - LEASE_DURATION / 2 - 50);
    await t.mutation(internal.relay.heartbeat, member);
    vi.setSystemTime(lease!.expiresAt + 50);
    await expect(t.mutation(internal.relay.heartbeat, member)).resolves.toBeNull();
  });

  it("blocks only new enrollment on the full cohort and reverses without reinstating the suspended guest", async () => {
    const t = await start();
    const target = await guest(t, 1, lobby, 7);
    const bystander = await guest(t, 2, lobby, 7);
    const reporter = await guest(t, 3);
    await t.mutation(internal.publicRooms.report, { ...reporter.member, targetGuestId: target.guestId, reason: "spam" });
    const [{ caseId }] = await caseQueue(t);
    await expect(t.mutation(internal.moderation.applyEnrollmentCooldown, { caseId })).rejects.toThrow("cooldown_unavailable");
    await t.mutation(internal.moderation.review, { caseId, decision: "suspend" });
    await t.mutation(internal.moderation.applyEnrollmentCooldown, { caseId });
    const first = await t.query(internal.moderation.enrollmentCooldown, { caseId });
    expect(first).toMatchObject({ cohortAvailable: true, startedAt: expect.any(Number), until: expect.any(Number) });
    expect(first).not.toHaveProperty("cohort");
    expect(first!.until! - first!.startedAt!).toBe(ENROLLMENT_COOLDOWN);
    vi.advanceTimersByTime(MINUTE);
    await t.mutation(internal.moderation.applyEnrollmentCooldown, { caseId });
    expect(await t.query(internal.moderation.enrollmentCooldown, { caseId })).toEqual(first);

    const fresh = { credential: hex(4), cohort: target.cohort, cohortKnown: true };
    await expect(t.mutation(internal.relay.enroll, fresh)).rejects.toThrow("enrollment_cooldown");
    const collision = target.cohort.slice(0, -1) + "1";
    await expect(t.mutation(internal.relay.enroll, { credential: hex(5), cohort: collision, cohortKnown: true }))
      .resolves.toEqual(expect.any(String));
    await expect(t.mutation(internal.relay.enroll, { credential: bystander.member.credential, cohort: target.cohort, cohortKnown: true }))
      .resolves.toBe(bystander.guestId);
    await expect(t.mutation(internal.relay.join, {
      ...bystander.member, lease: uuid(12), room: sketch, cohort: bystander.cohort, nickname: "Guest 2", color: 1, rulesVersion: RULES_VERSION,
    })).resolves.toMatchObject({ guestId: bystander.guestId });

    await t.mutation(internal.moderation.reverseEnrollmentCooldown, { caseId, reason: "review_corrected" });
    await t.mutation(internal.moderation.applyEnrollmentCooldown, { caseId });
    expect(await t.query(internal.moderation.enrollmentCooldown, { caseId })).toMatchObject({
      until: first!.until, cohortAvailable: false, reversedAt: expect.any(Number), reversalReason: "review_corrected",
    });
    await expect(t.mutation(internal.relay.enroll, fresh)).resolves.toEqual(expect.any(String));
    await expect(t.mutation(internal.relay.enroll, { credential: target.member.credential, cohort: target.cohort }))
      .rejects.toThrow("suspended");
  });

  it("preserves overlapping cooldowns and drops the cohort when the final cooldown expires", async () => {
    const t = await start();
    const first = await guest(t, 1, lobby, 7);
    const second = await guest(t, 2, lobby, 7);
    const reporter = await guest(t, 3);
    for (const target of [first, second]) {
      await t.mutation(internal.publicRooms.report, { ...reporter.member, targetGuestId: target.guestId, reason: "harassment" });
    }
    const cases = await caseQueue(t);
    const firstCase = cases.find(({ targetGuestId }) => targetGuestId === first.guestId)!;
    const secondCase = cases.find(({ targetGuestId }) => targetGuestId === second.guestId)!;
    for (const { caseId } of cases) {
      await t.mutation(internal.moderation.review, { caseId, decision: "suspend" });
      await t.mutation(internal.moderation.applyEnrollmentCooldown, { caseId });
    }
    await t.mutation(internal.moderation.reverseSuspension, { caseId: firstCase.caseId, reason: "appeal_accepted" });
    const fresh = { credential: hex(4), cohort: first.cohort, cohortKnown: true };
    await expect(t.mutation(internal.relay.enroll, fresh)).rejects.toThrow("enrollment_cooldown");
    vi.advanceTimersByTime(ENROLLMENT_COOLDOWN + MINUTE);
    await expect(t.mutation(internal.relay.enroll, fresh)).resolves.toEqual(expect.any(String));
    await t.mutation(internal.retention.expire, {});
    expect(await t.query(internal.moderation.enrollmentCooldown, { caseId: secondCase.caseId }))
      .toMatchObject({ cohortAvailable: false, startedAt: expect.any(Number), until: expect.any(Number) });
    await expect(t.mutation(internal.relay.enroll, { credential: second.member.credential, cohort: second.cohort }))
      .rejects.toThrow("suspended");
  });

  it("refuses a cooldown when no trusted active lease was available at suspension", async () => {
    const t = await start();
    const target = await guest(t, 1);
    const reporter = await guest(t, 2);
    await t.mutation(internal.publicRooms.report, { ...reporter.member, targetGuestId: target.guestId, reason: "spam" });
    const [{ caseId }] = await caseQueue(t);
    await t.mutation(internal.relay.leave, target.member);
    await t.mutation(internal.moderation.review, { caseId, decision: "suspend" });
    expect(await t.query(internal.moderation.enrollmentCooldown, { caseId })).toMatchObject({ cohortAvailable: false });
    await expect(t.mutation(internal.moderation.applyEnrollmentCooldown, { caseId })).rejects.toThrow("cooldown_unavailable");
    await expect(t.mutation(internal.relay.enroll, { credential: hex(3), cohort: target.cohort })).resolves.toEqual(expect.any(String));

    const unknown = await guest(t, 4);
    await t.mutation(internal.relay.join, {
      ...unknown.member, lease: uuid(40), room: lobby, cohort: unknown.cohort, cohortKnown: false, rulesVersion: RULES_VERSION, nickname: "Guest 4", color: 1,
    });
    await t.mutation(internal.publicRooms.report, { ...reporter.member, targetGuestId: unknown.guestId, reason: "spam" });
    const [unknownCase] = await caseQueue(t);
    await t.mutation(internal.moderation.review, { caseId: unknownCase.caseId, decision: "suspend" });
    await expect(t.mutation(internal.moderation.applyEnrollmentCooldown, { caseId: unknownCase.caseId }))
      .rejects.toThrow("cooldown_unavailable");
  });

  it("caps a late enrollment cooldown at the original suspension deadline", async () => {
    const t = await start();
    const target = await guest(t, 1);
    const reporter = await guest(t, 2);
    await t.mutation(internal.publicRooms.report, { ...reporter.member, targetGuestId: target.guestId, reason: "spam" });
    const [{ caseId }] = await caseQueue(t);
    await t.mutation(internal.moderation.review, { caseId, decision: "suspend" });
    vi.advanceTimersByTime(DAY - MINUTE);
    await t.mutation(internal.moderation.applyEnrollmentCooldown, { caseId });
    const cooldown = await t.query(internal.moderation.enrollmentCooldown, { caseId });
    expect(cooldown?.until).toBe(cooldown?.suspensionExpiresAt);
    expect(cooldown!.until! - cooldown!.startedAt!).toBeLessThan(ENROLLMENT_COOLDOWN);
    vi.advanceTimersByTime(2 * MINUTE);
    await expect(t.mutation(internal.relay.enroll, { credential: hex(3), cohort: target.cohort })).resolves.toEqual(expect.any(String));
  });

  it("reverses exactly one overlapping suspension and retains the original decision and reversal", async () => {
    const t = await start();
    const target = await guest(t, 1);
    const reporter = await guest(t, 2);
    const otherRoomReporter = await guest(t, 3, sketch);
    await t.mutation(internal.publicRooms.report, { ...reporter.member, targetGuestId: target.guestId, reason: "harassment" });
    const entry = { ...target.member, lease: uuid(11), room: sketch, cohort: target.cohort, rulesVersion: RULES_VERSION, nickname: "Guest 1", color: 1 };
    await t.mutation(internal.relay.join, entry);
    await t.mutation(internal.publicRooms.report, { ...otherRoomReporter.member, targetGuestId: target.guestId, reason: "spam" });
    const cases = await caseQueue(t);
    const first = cases.find((record) => record.room === lobby)!;
    const second = cases.find((record) => record.room === sketch)!;
    await t.mutation(internal.moderation.review, { caseId: first.caseId, decision: "suspend" });
    vi.advanceTimersByTime(MINUTE);
    await t.mutation(internal.moderation.review, { caseId: second.caseId, decision: "suspend" });
    const suspended = await caseQueue(t, "suspended");
    const earlier = suspended.find(({ caseId }) => caseId === first.caseId)!;
    const later = suspended.find(({ caseId }) => caseId === second.caseId)!;
    expect(later.suspendedUntil!).toBeGreaterThan(earlier.suspendedUntil!);

    await t.mutation(internal.moderation.reverseSuspension, { caseId: second.caseId, reason: "appeal_accepted" });
    const [reversed] = await caseQueue(t, "reversed");
    expect(reversed).toMatchObject({ caseId: second.caseId, reviewedAt: later.reviewedAt,
      suspendedUntil: later.suspendedUntil, reversedAt: expect.any(Number), reversalReason: "appeal_accepted" });
    expect(await t.run((ctx) => ctx.db.get("guests", target.guestId))).toMatchObject({ suspendedUntil: earlier.suspendedUntil });
    await expect(t.mutation(internal.relay.join, entry)).rejects.toThrow("suspended");
    vi.advanceTimersByTime(MINUTE);
    await t.mutation(internal.moderation.reverseSuspension, { caseId: second.caseId, reason: "other" });
    expect(await caseQueue(t, "reversed")).toEqual([reversed]);

    await t.mutation(internal.moderation.reverseSuspension, { caseId: first.caseId, reason: "review_corrected" });
    await expect(t.mutation(internal.relay.recordDrawing, { ...target.member, eventId: uuid(21), drawing })).rejects.toThrow("not_in_room");
    await expect(t.mutation(internal.relay.join, { ...entry, lease: uuid(12) })).resolves.toMatchObject({ guestId: target.guestId });
  });

  it("retains the active suspension after evidence expires and reversal never restores erased credentials", async () => {
    const t = await start();
    const target = await guest(t, 1);
    const reporter = await guest(t, 2);
    await t.mutation(internal.publicRooms.report, { ...reporter.member, targetGuestId: target.guestId, reason: "spam" });
    const [record] = await caseQueue(t);
    await t.mutation(internal.moderation.review, { caseId: record.caseId, decision: "suspend" });
    await t.mutation(internal.publicGuestData.erase, { credential: target.member.credential });
    await t.run(async (ctx) => {
      const sanction = await ctx.db.query("moderationSuspensions").withIndex("by_caseId", (q) => q.eq("caseId", record.caseId)).unique();
      // Earlier versions stored the deadline on the case and guest only.
      await ctx.db.delete("moderationSuspensions", sanction!._id);
      await ctx.db.patch("moderationCases", record.caseId, { expiresAt: Date.now() - 1 });
    });
    await t.mutation(internal.retention.expire, {});
    expect(await t.mutation(internal.moderation.evidence, { caseId: record.caseId })).toEqual([]);
    const active = await t.query(internal.moderation.activeSuspensions, { after: Date.now(), paginationOpts: { numItems: 10, cursor: null } });
    expect(active.page).toMatchObject([{ caseId: record.caseId, guestId: target.guestId }]);

    await t.mutation(internal.moderation.reverseSuspension, { caseId: record.caseId, reason: "review_corrected" });
    expect(await t.run((ctx) => ctx.db.get("guests", target.guestId))).toBeNull();
    await expect(t.mutation(internal.relay.join, {
      ...target.member, room: lobby, cohort: target.cohort, nickname: "Guest 1", color: 1, rulesVersion: RULES_VERSION,
    })).rejects.toThrow("invalid_credential");
    const [audit] = await t.run((ctx) => ctx.db.query("moderationSuspensions")
      .withIndex("by_caseId", (q) => q.eq("caseId", record.caseId)).take(1));
    expect(audit).toMatchObject({ expiresAt: active.page[0].expiresAt, reversedAt: expect.any(Number), reversalReason: "review_corrected" });
  });

  it("removes only a reported drawing and blocks a retry of the removed event", async () => {
    const t = await start();
    const target = await guest(t, 1);
    const reporter = await guest(t, 2);
    const bystander = await guest(t, 3);
    const input = { ...target.member, eventId: uuid(21), drawing };
    const removed = await t.mutation(internal.relay.recordDrawing, input);
    const kept = await t.mutation(internal.relay.recordDrawing, { ...input, eventId: uuid(22) });
    await t.mutation(internal.publicRooms.report, {
      ...reporter.member, targetGuestId: target.guestId, drawingId: removed.drawingId, reason: "unsafe_content",
    });
    const [record] = await caseQueue(t);
    await expect(t.mutation(internal.moderation.removeDrawing, { caseId: record.caseId, drawingId: kept.drawingId })).rejects.toThrow("unreported_drawing");
    const remove = { caseId: record.caseId, drawingId: removed.drawingId };
    await t.mutation(internal.moderation.removeDrawing, remove);
    await t.mutation(internal.moderation.removeDrawing, remove);
    await expect(t.mutation(internal.relay.recordDrawing, input)).rejects.toThrow("drawing_removed");
    const replay = await t.query(internal.relay.replay, { ...bystander.member, now: Date.now() });
    expect(replay.map(({ drawingId }) => drawingId)).toEqual([kept.drawingId]);
    expect(await t.mutation(internal.moderation.evidence, { caseId: record.caseId }))
      .toMatchObject([{ drawingId: removed.drawingId, drawing, drawingRemovedAt: expect.any(Number) }]);
    expect(await t.run((ctx) => ctx.db.get("drawings", removed.drawingId))).toBeNull();
  });

  it("requires both deployment gates and a separate relay bearer", async () => {
    vi.stubEnv("DUALSCREEN_PUBLIC_ROOMS", "false");
    const t = setup();
    expect((await t.query(internal.publicRooms.discover, {})).rooms).toEqual([]);
    await expect(t.mutation(internal.moderation.setEnabled, { enabled: true })).rejects.toThrow("disabled");
    vi.stubEnv("DUALSCREEN_PUBLIC_ROOMS", "true");
    await expect(t.mutation(internal.relay.enroll, { credential: hex(1), cohort: hex(1) })).rejects.toThrow("disabled");
    await t.mutation(internal.moderation.setEnabled, { enabled: true });
    expect((await t.query(internal.publicRooms.discover, {})).rooms.map(({ id }) => id)).toEqual([lobby, sketch]);
    vi.stubEnv("RELAY_SECRET", hex(88));
    await expect(t.fetch("/public-relay/enroll", {
      method: "POST",
      headers: { Authorization: `Bearer ${hex(89)}`, "Content-Type": "application/json" },
      body: JSON.stringify({ credential: hex(1), cohort: hex(1) }),
    })).resolves.toMatchObject({ status: 401 });
    const enrolled = await t.fetch("/public-relay/enroll", {
      method: "POST",
      headers: { Authorization: `Bearer ${hex(88)}`, "Content-Type": "application/json" },
      body: JSON.stringify({ credential: hex(1), cohort: hex(1) }),
    });
    expect(enrolled.status).toBe(200);
    expect(await enrolled.json()).toHaveProperty("guestId");
    await t.mutation(internal.moderation.setEnabled, { enabled: false });
    expect((await t.query(internal.publicRooms.discover, {})).rooms).toEqual([]);
  });

  it("authenticates by secret and rejects unknown, same-guest, and wrong-room reports", async () => {
    const t = await start();
    const own = await guest(t, 1);
    const target = await guest(t, 2);
    const otherRoom = await guest(t, 3, sketch);
    const late = await t.mutation(internal.relay.recordDrawing, { ...target.member, eventId: uuid(22), drawing });
    const lateArrival = await guest(t, 4);
    const reason = "harassment";
    const report = { targetGuestId: target.guestId, drawingId: late.drawingId, reason } as const;
    await expect(t.mutation(internal.publicRooms.report, { ...own.member, ...report, credential: hex(99) }))
      .rejects.toThrow("invalid_credential");
    await expect(t.mutation(internal.publicRooms.report, { ...target.member, ...report }))
      .rejects.toThrow("invalid_target");
    await expect(t.mutation(internal.publicRooms.report, { ...otherRoom.member, ...report }))
      .rejects.toThrow("invalid_target");
    await expect(t.mutation(internal.publicRooms.report, { ...lateArrival.member, ...report }))
      .rejects.toThrow("invalid_target");
    await expect(t.mutation(internal.publicRooms.report, { ...own.member, ...report, targetGuestId: lateArrival.guestId }))
      .rejects.toThrow("invalid_target");
    const saved = await t.run((ctx) => ctx.db.get("guests", own.guestId));
    expect(saved?.credentialHash).toMatch(/^[0-9a-f]{64}$/);
    expect(saved?.credentialHash).not.toBe(own.member.credential);
    expect(await caseQueue(t)).toEqual([]);
  });

  it("holds after three independent sources, preserves evidence, and restores via internal review", async () => {
    const t = await start();
    const target = await guest(t, 1);
    const first = await guest(t, 2);
    const sameNetwork = await guest(t, 3, lobby, 2);
    const second = await guest(t, 4);
    const third = await guest(t, 5);
    const bystander = await guest(t, 6);
    const send = { ...target.member, eventId: uuid(22), drawing };
    const accepted = await t.mutation(internal.relay.recordDrawing, send);
    await expect(t.mutation(internal.relay.recordDrawing, send)).resolves.toMatchObject({
      drawingId: accepted.drawingId,
      duplicate: true,
    });
    const report = { targetGuestId: target.guestId, drawingId: accepted.drawingId, reason: "unsafe_content" } as const;
    await t.mutation(internal.publicRooms.report, { ...first.member, ...report });
    await t.mutation(internal.publicRooms.report, { ...first.member, ...report });
    await t.mutation(internal.publicRooms.report, { ...sameNetwork.member, ...report });
    await t.mutation(internal.publicRooms.report, { ...second.member, ...report });
    expect(await caseQueue(t)).toMatchObject([{ reportCount: 3, held: false }]);

    expect(await t.query(internal.relay.replay, { ...first.member, now: Date.now() })).toEqual([]);
    expect(await t.query(internal.relay.replay, { ...bystander.member, now: Date.now() })).toHaveLength(1);
    await t.mutation(internal.publicRooms.report, { ...third.member, ...report });
    const [record] = await caseQueue(t);
    expect(record).toMatchObject({ reportCount: 4, held: true });
    expect(await t.query(internal.relay.replay, { ...first.member, now: Date.now() })).toEqual([]);
    await expect(t.mutation(internal.relay.recordDrawing, { ...send, eventId: uuid(23) })).rejects.toThrow("held");
    const evidence = await t.mutation(internal.moderation.evidence, { caseId: record.caseId });
    expect(evidence).toHaveLength(4);
    expect(evidence[0]).toMatchObject({ drawing, nickname: "Guest 1", reason: "unsafe_content" });
    expect(evidence[0]).not.toHaveProperty("reporterId");
    expect(evidence[0]).not.toHaveProperty("cohort");

    const review = { caseId: record.caseId, decision: "restore" } as const;
    await t.mutation(internal.moderation.review, review);
    await t.mutation(internal.moderation.review, review);
    expect(await caseQueue(t)).toEqual([]);
    expect(await caseQueue(t, "restored")).toMatchObject([{ held: false, status: "restored" }]);
    expect(await t.query(internal.relay.replay, { ...bystander.member, now: Date.now() })).toHaveLength(1);
    expect(await t.query(internal.relay.replay, { ...first.member, now: Date.now() })).toEqual([]);
  });

  it("requires three trusted independent cohorts and enough combined reporter weight", () => {
    const vote = (cohort: string, weight = 1, cohortKnown = true) => ({ cohort, weight, cohortKnown });
    expect(hasIndependentConsensus([vote("a", 1.5), vote("a", 1.5), vote("b", 1.5), vote("c", 1.5, false)])).toBe(false);
    expect(hasIndependentConsensus([vote("a"), vote("b"), vote("c", 0.5)])).toBe(false);
    expect(hasIndependentConsensus([vote("a", 1.5), vote("b"), vote("c", 0.5)])).toBe(true);
    expect(hasIndependentConsensus([vote("a", 0.25), vote("a", 0.5), vote("b"), vote("c")])).toBe(false);
  });

  it("reduces penalty levels with time and caps the ban at seven days", () => {
    const now = Date.now();
    const guest = { strikes: 4, lastStrikeAt: now };
    expect(decayedStrikes(guest, now + STRIKE_DECAY - 1)).toBe(4);
    expect(decayedStrikes(guest, now + 2 * STRIKE_DECAY)).toBe(2);
    expect(decayedStrikes(guest, now + 20 * DAY)).toBe(2);
    expect(decayedStrikes(guest, now + 4 * STRIKE_DECAY)).toBe(0);
    expect([1, 2, 3, 4].map(penaltyForStrike)).toEqual([
      { level: "hide", duration: REPORT_WINDOW }, { level: "mute", duration: HOUR },
      { level: "mute", duration: DAY }, { level: "ban", duration: 7 * DAY },
    ]);
  });

  it("applies automatic timed mutes and a network ban in fresh independent report windows", async () => {
    const t = await start();
    const target = await guest(t, 1);
    const witnesses = [await guest(t, 2), await guest(t, 3), await guest(t, 4)];
    const vote = async () => {
      for (const witness of witnesses) {
        await t.mutation(internal.publicRooms.report, {
          ...witness.member, targetGuestId: target.guestId, reason: "spam",
        });
      }
    };
    const rejoin = async (offset: number) => {
      for (const [index, peer] of [target, ...witnesses].entries()) {
        peer.member.lease = uuid(offset + index);
        await t.mutation(internal.relay.join, {
          ...peer.member, room: lobby, rulesVersion: RULES_VERSION, nickname: "Guest", color: 1,
          cohort: peer.cohort, cohortKnown: true,
        });
      }
    };
    const send = (id: number) => t.mutation(internal.relay.recordDrawing, { ...target.member, eventId: uuid(id), drawing });

    await vote();
    await expect(send(10)).rejects.toThrow("held");
    expect(await priorityQueue(t, "digest")).toEqual([]);
    vi.advanceTimersByTime(REPORT_WINDOW + MINUTE);
    await rejoin(20);
    await vote();
    await expect(send(11)).rejects.toThrow("muted");
    expect(await priorityQueue(t, "digest")).toHaveLength(1);

    vi.advanceTimersByTime(HOUR + MINUTE);
    await rejoin(30);
    await expect(send(12)).resolves.toMatchObject({ duplicate: false });
    await vote();
    await expect(send(13)).rejects.toThrow("muted");
    vi.advanceTimersByTime(DAY + MINUTE);
    await rejoin(40);
    await vote();
    await expect(send(14)).rejects.toThrow("suspended");
    await expect(t.mutation(internal.relay.enroll, { credential: hex(5), cohort: target.cohort, cohortKnown: true }))
      .rejects.toThrow("banned");
    expect(await priorityQueue(t, "digest")).toHaveLength(3);
  });

  it("filters keyboard text and public names, cools new devices, and requires a fresh name after a report", async () => {
    const t = await start();
    const credential = hex(1);
    const cohort = hex(3);
    const publicGuest = { credential, lease: uuid(1), rulesVersion: RULES_VERSION, room: lobby, color: 1, cohort, cohortKnown: true };
    const guestId = await t.mutation(internal.relay.enroll, { credential, cohort });
    const join = (nickname: string, lease = publicGuest.lease) => t.mutation(internal.relay.join, { ...publicGuest, nickname, lease });
    await expect(join("Staff")).rejects.toThrow("invalid_name");
    await expect(join("example.com")).rejects.toThrow("invalid_name");
    await join("Friendly");
    const submit = (text: string) => t.mutation(internal.relay.recordDrawing, {
      credential, lease: publicGuest.lease, eventId: uuid(10), drawing: { ...drawing, text },
    });
    await expect(submit("hello")).rejects.toThrow("posting_cooldown");
    vi.advanceTimersByTime(FRESH_DEVICE_COOLDOWN);
    await expect(submit("go to example.com")).rejects.toThrow("filtered_text");
    await expect(submit("hello")).resolves.toMatchObject({ duplicate: false });
    const reporter = await guest(t, 2);
    await t.mutation(internal.publicRooms.report, {
      ...reporter.member, targetGuestId: guestId, reason: "inappropriate_name",
    });
    await expect(submit("hello again")).rejects.toThrow("rename_required");
    await expect(join("FRIENDLY", uuid(3))).rejects.toThrow("rename_required");
    await expect(join("Mango", uuid(3))).resolves.toMatchObject({ guestId, nickname: "Mango" });
  });

  it("holds serious reports immediately and handles reversals through low-priority appeals", async () => {
    const t = await start();
    const target = await guest(t, 1);
    const reporter = await guest(t, 2);
    const observer = await guest(t, 3);
    const input = { ...target.member, drawing, eventId: uuid(20) };
    const accepted = await t.mutation(internal.relay.recordDrawing, input);
    await t.mutation(internal.publicRooms.report, {
      ...reporter.member, targetGuestId: target.guestId, drawingId: accepted.drawingId, reason: "threats",
    });
    expect(await t.query(internal.relay.replay, { ...observer.member, now: Date.now() })).toEqual([]);
    await expect(t.mutation(internal.relay.recordDrawing, { ...input, eventId: uuid(22) })).rejects.toThrow("held");
    const [{ caseId }] = await priorityQueue(t, "digest");
    await t.mutation(internal.moderation.review, { caseId, decision: "uphold" });
    await expect(t.mutation(internal.relay.recordDrawing, { ...input, eventId: uuid(22) })).rejects.toThrow("muted");
    const appeal = { credential: target.member.credential, message: "Please check the original drawing.", requestId: "appeal123" };
    await t.mutation(internal.publicRooms.appeal, appeal);
    await t.mutation(internal.publicRooms.appeal, appeal);
    const pending = await priorityQueue(t, "low");
    expect(pending).toMatchObject([{ appealOf: caseId, appealMessage: appeal.message }]);
    await t.mutation(internal.moderation.review, { caseId: pending[0].caseId, decision: "restore" });
    expect(await priorityQueue(t, "low")).toEqual([]);
    expect(await t.query(internal.relay.replay, { ...observer.member, now: Date.now() })).toHaveLength(1);
    await expect(t.mutation(internal.relay.recordDrawing, { ...input, eventId: uuid(22) })).resolves.toMatchObject({ duplicate: false });
  });

  it("preserves child safety evidence after erasure and retention, logs access and issues a retryable alert", async () => {
    const t = await start();
    const target = await guest(t, 1);
    const reporter = await guest(t, 2);
    const { drawingId } = await t.mutation(internal.relay.recordDrawing, { ...target.member, drawing, eventId: uuid(20) });
    const report = { ...reporter.member, targetGuestId: target.guestId, drawingId, reason: "child_safety" } as const;
    await t.mutation(internal.publicRooms.report, report);
    await t.mutation(internal.publicRooms.report, report);
    const [{ caseId }] = await priorityQueue(t, "immediate");
    const lease = uuid(88);
    const claimed = await t.mutation(internal.relay.claimAlerts, { lease });
    expect(claimed).toMatchObject({ kind: "child_safety", count: 1, ids: [expect.any(String)] });
    expect(await t.mutation(internal.relay.claimAlerts, { lease })).toEqual(claimed);
    expect(await t.mutation(internal.relay.claimAlerts, { lease: uuid(89) })).toBeNull();
    vi.advanceTimersByTime(2 * MINUTE + 1);
    expect(await t.mutation(internal.relay.claimAlerts, { lease: uuid(89) })).toEqual(claimed);
    await expect(t.mutation(internal.relay.ackAlerts, { lease, ids: claimed!.ids })).rejects.toThrow("conflict");
    await t.mutation(internal.relay.ackAlerts, { lease: uuid(89), ids: claimed!.ids });
    await t.mutation(internal.relay.ackAlerts, { lease: uuid(89), ids: claimed!.ids });
    expect(await t.mutation(internal.moderation.review, { caseId, decision: "preserve_and_report" }))
      .toEqual({ reportingUrl: "https://report.cybertip.org/" });
    await t.mutation(internal.publicGuestData.erase, { credential: target.member.credential });
    await t.finishAllScheduledFunctions(() => vi.runAllTimers());
    vi.advanceTimersByTime(31 * DAY);
    await t.mutation(internal.retention.expire, {});
    expect(await t.mutation(internal.moderation.evidence, { caseId })).toMatchObject([{ drawingId, drawing }]);
    const audit = await t.query(internal.moderation.audit, { caseId, paginationOpts: { cursor: null, numItems: 10 } });
    expect(audit.page).toMatchObject([{ action: "read_evidence" }, { action: "preserve_and_report" }]);
  });

  it("enforces per-guest drawing limits, two-way blocks and persistent one-way mutes", async () => {
    const t = await start();
    const first = await guest(t, 1);
    const second = await guest(t, 2);
    const unmuted = await guest(t, 3);
    const mute = { targetGuestId: second.guestId, muted: true, blocked: false };
    await t.mutation(internal.publicRooms.setPreference, { credential: first.member.credential, ...mute });
    expect(await t.query(internal.publicRooms.preferences, { credential: first.member.credential })).toEqual([mute]);
    expect(await t.query(internal.publicRooms.preferences, { credential: second.member.credential })).toEqual([]);
    const send = { ...second.member, drawing };
    await expect(t.mutation(internal.relay.recordDrawing, { ...send, eventId: uuid(21) })).resolves.toMatchObject({
      audience: expect.arrayContaining([second.guestId, unmuted.guestId]),
    });
    expect(await t.query(internal.relay.replay, { ...first.member, now: Date.now() })).toEqual([]);
    await expect(t.mutation(internal.relay.recordDrawing, { ...first.member, drawing, eventId: uuid(11) }))
      .resolves.toMatchObject({ audience: expect.arrayContaining([second.guestId]) });
    await t.mutation(internal.publicRooms.setPreference, { credential: first.member.credential, ...mute, blocked: true });
    expect(await t.query(internal.relay.replay, { ...second.member, now: Date.now() }))
      .not.toEqual(expect.arrayContaining([expect.objectContaining({ author: expect.objectContaining({ guestId: first.guestId }) })]));

    for (const peer of [first, second]) {
      await t.mutation(internal.relay.join, {
        ...peer.member, cohort: peer.cohort, room: sketch, nickname: "Guest", color: 0, rulesVersion: RULES_VERSION,
      });
    }
    const blocked = await t.mutation(internal.relay.recordDrawing, { ...send, eventId: uuid(22) });
    expect(blocked.audience).toEqual([second.guestId]);
    await t.mutation(internal.publicRooms.setPreference, { credential: first.member.credential, ...mute, muted: false });
    const unblocked = await t.mutation(internal.relay.recordDrawing, { ...send, eventId: uuid(23) });
    expect(unblocked.audience).toEqual(expect.arrayContaining([first.guestId, second.guestId]));
    await expect(t.mutation(internal.relay.recordDrawing, { ...send, eventId: uuid(24) })).rejects.toThrow("RateLimited");
    await expect(t.mutation(internal.relay.recordDrawing, { ...send, eventId: uuid(25), drawing: { ...drawing, data: "AAAA" } }))
      .rejects.toThrow("bad_drawing");
  });

  it("expires unreported drawings promptly, retains flagged evidence, and enforces suspension on reconnect", async () => {
    const t = await start();
    const target = await guest(t, 1);
    const reporter = await guest(t, 2);
    const result = await t.mutation(internal.relay.recordDrawing, { ...target.member, drawing, eventId: uuid(21) });
    await t.mutation(internal.publicRooms.report, {
      ...reporter.member, targetGuestId: target.guestId, drawingId: result.drawingId, reason: "spam",
    });
    const [record] = await caseQueue(t);
    await t.mutation(internal.moderation.review, { caseId: record.caseId, decision: "suspend" });
    await expect(t.mutation(internal.relay.join, {
      ...target.member, cohort: target.cohort, room: sketch, nickname: "Guest", color: 0, rulesVersion: RULES_VERSION,
    })).rejects.toThrow("suspended");
    vi.advanceTimersByTime(DRAWING_RETENTION + MINUTE);
    await t.mutation(internal.retention.expire, {});
    expect(await t.run((ctx) => ctx.db.get("drawings", result.drawingId))).toBeNull();
    expect(await t.mutation(internal.moderation.evidence, { caseId: record.caseId })).toHaveLength(1);
    vi.advanceTimersByTime(30 * DAY);
    await t.mutation(internal.retention.expire, {});
    expect(await t.mutation(internal.moderation.evidence, { caseId: record.caseId })).toEqual([]);
    expect(await caseQueue(t, "suspended")).toEqual([]);
  });

  it("removes incoming preferences for expired guests while keeping other preferences", async () => {
    const t = await start();
    const expired = await guest(t, 1);
    const owner = await guest(t, 2);
    const other = await guest(t, 3);
    const spare = { targetGuestId: other.guestId, muted: true, blocked: false };
    await t.mutation(internal.publicRooms.setPreference, { credential: owner.member.credential, ...spare });
    await t.mutation(internal.publicRooms.setPreference, {
      credential: owner.member.credential, targetGuestId: expired.guestId, muted: false, blocked: true,
    });
    await t.run((ctx) => ctx.db.patch("guests", expired.guestId, { expiresAt: Date.now() }));

    await t.mutation(internal.retention.expire, {});
    await t.finishAllScheduledFunctions(() => vi.runAllTimers());

    expect(await t.run((ctx) => ctx.db.query("preferences").take(3))).toEqual([
      expect.objectContaining({ guestId: owner.guestId, ...spare }),
    ]);
  });

  it("erases only the authenticated guest and their durable room data even with discovery disabled", async () => {
    const t = await start();
    const own = await guest(t, 1);
    const other = await guest(t, 2);
    const ownDrawing = await t.mutation(internal.relay.recordDrawing, { ...own.member, eventId: uuid(11), drawing });
    const otherDrawing = await t.mutation(internal.relay.recordDrawing, { ...other.member, eventId: uuid(22), drawing });
    await t.mutation(internal.publicRooms.setPreference, {
      credential: own.member.credential, targetGuestId: other.guestId, muted: true, blocked: false,
    });
    await t.mutation(internal.publicRooms.setPreference, {
      credential: other.member.credential, targetGuestId: own.guestId, muted: false, blocked: true,
    });
    vi.stubEnv("RELAY_SECRET", hex(88));
    const headers = { Authorization: `Bearer ${hex(88)}`, "Content-Type": "application/json" };
    const erase = (input: object, authorization = headers.Authorization) => t.fetch("/public-relay/erase", {
      method: "POST", headers: { ...headers, Authorization: authorization }, body: JSON.stringify(input),
    });
    await expect(erase({ credential: own.member.credential }, `Bearer ${hex(89)}`)).resolves.toMatchObject({ status: 401 });
    await expect(erase({ credential: other.member.credential, guestId: own.guestId })).resolves.toMatchObject({ status: 400 });
    expect(await t.run((ctx) => ctx.db.get("guests", other.guestId))).not.toBeNull();
    await t.mutation(internal.moderation.setEnabled, { enabled: false });
    const response = await erase({ credential: own.member.credential });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ guestId: own.guestId });
    expect(await (await erase({ credential: own.member.credential })).json()).toEqual({ guestId: null });

    expect(await t.run((ctx) => ctx.db.get("drawings", ownDrawing.drawingId))).toBeNull();
    expect(await t.run((ctx) => ctx.db.get("drawings", otherDrawing.drawingId))).toMatchObject({ audience: [other.guestId] });
    expect(await t.query(internal.publicRooms.preferences, { credential: other.member.credential })).toEqual([]);
    await expect(t.query(internal.publicRooms.preferences, { credential: own.member.credential })).rejects.toThrow("invalid_credential");
    await t.finishAllScheduledFunctions(() => vi.runAllTimers());
    expect(await t.run((ctx) => ctx.db.query("preferences").take(10))).toEqual([]);

    await t.mutation(internal.moderation.setEnabled, { enabled: true });
    await expect(t.mutation(internal.relay.recordDrawing, { ...own.member, eventId: uuid(12), drawing })).rejects.toThrow("invalid_credential");
    await expect(t.query(internal.relay.replay, { ...other.member, now: Date.now() })).rejects.toThrow("not_in_room");
    const rejoined = { credential: other.member.credential, lease: uuid(39) };
    await t.mutation(internal.relay.join, {
      ...rejoined, room: lobby, cohort: other.cohort, nickname: "Guest 2", color: 1, rulesVersion: RULES_VERSION,
    });
    expect(await t.query(internal.relay.replay, { ...rejoined, now: Date.now() })).toEqual([]);
  });

  it("redacts erased guests' evidence while preserving independent reports and suspension deadlines", async () => {
    const t = await start();
    const erased = await guest(t, 1);
    const target = await guest(t, 2);
    const second = await guest(t, 3);
    const third = await guest(t, 4);
    const erasedDrawing = await t.mutation(internal.relay.recordDrawing, { ...erased.member, eventId: uuid(11), drawing });
    const targetDrawing = await t.mutation(internal.relay.recordDrawing, { ...target.member, eventId: uuid(22), drawing });
    await t.mutation(internal.publicRooms.report, {
      ...target.member, targetGuestId: erased.guestId, drawingId: erasedDrawing.drawingId, reason: "spam",
    });
    const input = { targetGuestId: target.guestId, drawingId: targetDrawing.drawingId, reason: "unsafe_content" } as const;
    await t.mutation(internal.publicRooms.report, { ...erased.member, ...input });
    await t.mutation(internal.publicRooms.report, { ...second.member, ...input });
    const cases = await caseQueue(t);
    const erasedCase = cases.find(({ targetGuestId }) => targetGuestId === erased.guestId)!;
    const targetCase = cases.find(({ targetGuestId }) => targetGuestId === target.guestId)!;

    await t.mutation(internal.publicGuestData.erase, { credential: erased.member.credential });
    const redacted = await t.mutation(internal.moderation.evidence, { caseId: erasedCase.caseId });
    expect(redacted).toEqual([{ reportedAt: expect.any(Number), reason: "spam" }]);
    await t.finishAllScheduledFunctions(() => vi.runAllTimers());
    const reporterRows = await t.run((ctx) => ctx.db.query("reports")
      .withIndex("by_reporterId", (q) => q.eq("reporterId", erased.guestId)).take(10));
    expect(reporterRows).toEqual([]);
    const redactedRows = await t.run((ctx) => ctx.db.query("reports")
      .withIndex("by_caseId", (q) => q.eq("caseId", erasedCase.caseId)).take(10));
    expect(redactedRows[0]).not.toHaveProperty("drawing");
    expect(redactedRows[0]).not.toHaveProperty("nickname");

    await t.mutation(internal.publicRooms.report, { ...third.member, ...input });
    expect((await caseQueue(t)).find(({ caseId }) => caseId === targetCase.caseId)).toMatchObject({ held: true, reportCount: 3 });
    await t.mutation(internal.moderation.review, { caseId: targetCase.caseId, decision: "suspend" });
    const [decision] = await caseQueue(t, "suspended");
    const deadline = decision.suspendedUntil;
    await t.mutation(internal.publicGuestData.erase, { credential: target.member.credential });
    expect(await t.run((ctx) => ctx.db.get("guests", target.guestId))).toMatchObject({ deleted: true, expiresAt: deadline });
    await expect(t.mutation(internal.relay.enroll, { credential: target.member.credential, cohort: target.cohort })).rejects.toThrow("suspended");
    vi.advanceTimersByTime(DAY + MINUTE);
    await t.mutation(internal.retention.expire, {});
    expect(await t.run((ctx) => ctx.db.get("guests", target.guestId))).toBeNull();
    expect(await caseQueue(t, "suspended")).toMatchObject([{ caseId: targetCase.caseId, suspendedUntil: deadline }]);
  });

  it("fences guest access and permits operator erasure replay only during a closed restore", async () => {
    const t = await start();
    const saved = await guest(t, 1);
    const replay = () => t.mutation(internal.publicGuestData.reapplyErasure, { guestId: saved.guestId });
    await expect(replay()).rejects.toThrow("recovery_gates_open");

    vi.stubEnv("DUALSCREEN_RESTORE_MODE", "true");
    expect((await t.query(internal.publicRooms.discover, {})).rooms).toEqual([]);
    await expect(t.query(internal.publicRooms.preferences, { credential: saved.member.credential })).rejects.toThrow("disabled");
    await expect(t.mutation(internal.publicGuestData.erase, { credential: saved.member.credential })).rejects.toThrow("disabled");
    await expect(t.mutation(internal.moderation.setEnabled, { enabled: true })).rejects.toThrow("disabled");
    await expect(replay()).rejects.toThrow("recovery_gates_open");

    vi.stubEnv("DUALSCREEN_PUBLIC_ROOMS", "false");
    await expect(replay()).rejects.toThrow("recovery_gates_open");
    await t.mutation(internal.moderation.setEnabled, { enabled: false });
    await replay();
    await replay();
    await t.finishAllScheduledFunctions(() => vi.runAllTimers());

    vi.stubEnv("DUALSCREEN_RESTORE_MODE", "false");
    expect((await t.query(internal.publicRooms.discover, {})).rooms).toEqual([]);
    await expect(t.query(internal.publicRooms.preferences, { credential: saved.member.credential })).rejects.toThrow("invalid_credential");
    await expect(replay()).rejects.toThrow("recovery_gates_open");
  });

  it("restarts missing scheduled privacy cleanup for a guest already absent from the snapshot", async () => {
    const t = await start();
    const erased = await guest(t, 1);
    const witness = await guest(t, 2);
    await t.mutation(internal.publicRooms.report, {
      ...witness.member, targetGuestId: erased.guestId, reason: "spam",
    });
    await t.mutation(internal.publicRooms.setPreference, {
      credential: witness.member.credential, targetGuestId: erased.guestId, muted: true, blocked: false,
    });
    // Simulate the snapshot after primary removal and before the background scrub.
    await t.run(async (ctx) => {
      const member = await ctx.db.query("members").withIndex("by_guestId", (q) => q.eq("guestId", erased.guestId)).unique();
      await ctx.db.delete("members", member!._id);
      await ctx.db.delete("guests", erased.guestId);
    });
    vi.stubEnv("DUALSCREEN_RESTORE_MODE", "true");
    vi.stubEnv("DUALSCREEN_PUBLIC_ROOMS", "false");
    await t.mutation(internal.moderation.setEnabled, { enabled: false });
    await t.mutation(internal.publicGuestData.reapplyErasure, { guestId: erased.guestId });
    await t.finishAllScheduledFunctions(() => vi.runAllTimers());

    expect(await t.run((ctx) => ctx.db.query("preferences").take(5))).toEqual([]);
    const [report] = await t.run((ctx) => ctx.db.query("reports").take(5));
    expect(report).toMatchObject({ reason: "spam", reporterId: witness.guestId });
    expect(report).not.toHaveProperty("nickname");
    expect(report).not.toHaveProperty("color");
  });
});
