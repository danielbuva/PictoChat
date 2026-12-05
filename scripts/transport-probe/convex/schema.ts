import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const drawingFields = {
  id: v.string(),
  w: v.literal(228),
  h: v.union(v.literal(16), v.literal(32), v.literal(48), v.literal(64), v.literal(80)),
  data: v.string(),
};

export default defineSchema({
  rooms: defineTable({ key: v.string(), seq: v.number() }).index("by_key", ["key"]),
  drawings: defineTable({
    ...drawingFields,
    room: v.string(),
    seq: v.number(),
  })
    .index("by_room_and_seq", ["room", "seq"])
    .index("by_room_and_id", ["room", "id"]),
});
