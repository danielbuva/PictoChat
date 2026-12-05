import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { alertKind, auditAction, casePriority, caseStatus, drawing, penaltyLevel, reason, reversalReason, room } from "./model/policy";

export default defineSchema({
  feedbackReceipts: defineTable({
    requestId: v.string(),
    fingerprint: v.string(),
    state: v.union(v.literal("pending"), v.literal("submitted")),
    previewIssue: v.optional(v.object({ number: v.number(), labelled: v.boolean() })),
    expiresAt: v.number(),
  })
    .index("by_requestId_and_expiresAt", ["requestId", "expiresAt"])
    .index("by_fingerprint_and_expiresAt", ["fingerprint", "expiresAt"]),
  publicConfig: defineTable({ key: v.literal("public"), enabled: v.boolean(), revision: v.optional(v.number()), generation: v.optional(v.number()) })
    .index("by_key", ["key"]),
  guests: defineTable({
    credentialHash: v.string(),
    expiresAt: v.number(),
    suspendedUntil: v.optional(v.number()),
    legacySuspendedUntil: v.optional(v.number()),
    deleted: v.optional(v.boolean()),
    createdAt: v.optional(v.number()),
    lastRoom: v.optional(room),
    renameFrom: v.optional(v.string()),
    renameCaseId: v.optional(v.id("moderationCases")),
    reporterRating: v.optional(v.number()),
    strikes: v.optional(v.number()),
    lastStrikeAt: v.optional(v.number()),
  })
    .index("by_credentialHash", ["credentialHash"])
    .index("by_expiresAt", ["expiresAt"]),
  members: defineTable({
    guestId: v.id("guests"),
    room,
    lease: v.string(),
    generation: v.optional(v.number()),
    reported: v.optional(v.array(v.id("guests"))),
    cohort: v.string(),
    cohortKnown: v.optional(v.boolean()),
    nickname: v.string(),
    color: v.number(),
    expiresAt: v.number(),
  })
    .index("by_guestId", ["guestId"])
    .index("by_room_and_expiresAt", ["room", "expiresAt"])
    .index("by_room_and_generation_and_expiresAt", ["room", "generation", "expiresAt"])
    .index("by_expiresAt", ["expiresAt"]),
  preferences: defineTable({
    guestId: v.id("guests"),
    targetGuestId: v.id("guests"),
    muted: v.boolean(),
    blocked: v.boolean(),
  }).index("by_guestId_and_targetGuestId", ["guestId", "targetGuestId"])
    .index("by_targetGuestId", ["targetGuestId"]),
  drawingRings: defineTable({
    room,
    drawingIds: v.array(v.id("drawings")),
  }).index("by_room", ["room"]),
  drawings: defineTable({
    room,
    authorId: v.id("guests"),
    eventId: v.string(),
    nickname: v.string(),
    color: v.number(),
    audience: v.array(v.id("guests")),
    audienceLeases: v.optional(v.array(v.object({ guestId: v.id("guests"), lease: v.string() }))),
    drawing,
    expiresAt: v.number(),
  })
    .index("by_room_and_authorId_and_eventId", ["room", "authorId", "eventId"])
    .index("by_expiresAt", ["expiresAt"]),
  drawingRemovals: defineTable({
    room,
    authorId: v.id("guests"),
    eventId: v.string(),
    expiresAt: v.number(),
  })
    .index("by_room_and_authorId_and_eventId", ["room", "authorId", "eventId"])
    .index("by_authorId", ["authorId"])
    .index("by_expiresAt", ["expiresAt"]),
  moderationCases: defineTable({
    room,
    targetGuestId: v.id("guests"),
    status: caseStatus,
    held: v.boolean(),
    reportCount: v.number(),
    updatedAt: v.number(),
    expiresAt: v.optional(v.number()),
    priority: v.optional(casePriority),
    severe: v.optional(v.boolean()),
    acceptingReports: v.optional(v.boolean()),
    penaltyUntil: v.optional(v.number()),
    penaltyLevel: v.optional(penaltyLevel),
    appealOf: v.optional(v.id("moderationCases")),
    appealRequestId: v.optional(v.string()),
    appealMessage: v.optional(v.string()),
    preservedAt: v.optional(v.number()),
    reviewedAt: v.optional(v.number()),
    suspendedUntil: v.optional(v.number()),
    reversedAt: v.optional(v.number()),
    reversalReason: v.optional(reversalReason),
  })
    .index("by_room_target_status_appeal_accepting", ["room", "targetGuestId", "status", "appealOf", "acceptingReports"])
    .index("by_target_severe_status", ["targetGuestId", "severe", "status"])
    .index("by_target_penaltyUntil", ["targetGuestId", "penaltyUntil"])
    .index("by_target_appealRequestId", ["targetGuestId", "appealRequestId"])
    .index("by_appealOf_and_status", ["appealOf", "status"])
    .index("by_status_priority_updatedAt", ["status", "priority", "updatedAt"])
    .index("by_targetGuestId", ["targetGuestId"])
    .index("by_targetGuestId_and_status_and_suspendedUntil", ["targetGuestId", "status", "suspendedUntil"])
    .index("by_status_and_updatedAt", ["status", "updatedAt"])
    .index("by_expiresAt", ["expiresAt"]),
  moderationSuspensions: defineTable({
    caseId: v.id("moderationCases"),
    guestId: v.id("guests"),
    issuedAt: v.number(),
    expiresAt: v.number(),
    reversedAt: v.optional(v.number()),
    reversalReason: v.optional(reversalReason),
    cohort: v.optional(v.string()),
    cohortExpiresAt: v.optional(v.number()),
    networkBan: v.optional(v.boolean()),
    cooldownStartedAt: v.optional(v.number()),
    cooldownUntil: v.optional(v.number()),
    cooldownReversedAt: v.optional(v.number()),
    cooldownReversalReason: v.optional(reversalReason),
  })
    .index("by_caseId", ["caseId"])
    .index("by_guestId_and_reversedAt_and_expiresAt", ["guestId", "reversedAt", "expiresAt"])
    .index("by_reversedAt_and_expiresAt", ["reversedAt", "expiresAt"])
    .index("by_cohort_reversedAt_cooldownReversedAt_cooldownUntil", ["cohort", "reversedAt", "cooldownReversedAt", "cooldownUntil"])
    .index("by_cohort_ban_reversedAt_expiresAt", ["cohort", "networkBan", "reversedAt", "expiresAt"])
    .index("by_cohortExpiresAt", ["cohortExpiresAt"])
    .index("by_expiresAt", ["expiresAt"]),
  reports: defineTable({
    caseId: v.id("moderationCases"),
    reporterId: v.optional(v.id("guests")),
    cohort: v.string(),
    cohortKnown: v.optional(v.boolean()),
    weight: v.optional(v.number()),
    reason,
    nickname: v.optional(v.string()),
    color: v.optional(v.number()),
    drawing: v.optional(drawing),
    drawingId: v.optional(v.id("drawings")),
    drawingRemovedAt: v.optional(v.number()),
  })
    .index("by_caseId", ["caseId"])
    .index("by_reporterId", ["reporterId"])
    .index("by_caseId_and_reporterId", ["caseId", "reporterId"]),
  moderationAlerts: defineTable({
    caseId: v.optional(v.id("moderationCases")),
    kind: alertKind,
    dueAt: v.number(),
    count: v.number(),
    lease: v.optional(v.string()),
    availableAt: v.number(),
    sentAt: v.optional(v.number()),
  })
    .index("by_kind_and_dueAt", ["kind", "dueAt"])
    .index("by_kind_sent_available", ["kind", "sentAt", "availableAt"])
    .index("by_sentAt", ["sentAt"])
    .index("by_lease", ["lease"]),
  moderationAudit: defineTable({
    caseId: v.id("moderationCases"),
    action: auditAction,
    at: v.number(),
    expiresAt: v.optional(v.number()),
  })
    .index("by_caseId", ["caseId"])
    .index("by_expiresAt", ["expiresAt"]),
});
