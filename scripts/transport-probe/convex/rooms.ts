import { v } from "convex/values";
import { ROOM_REPLAY_BUFFER } from "../../../shared/src/constants";
import { parseClientMsg } from "../../../shared/src/protocol";
import { mutation, query } from "./_generated/server";
import { drawingFields } from "./schema";

// This project runs on loopback with generated drawings and disposable data.
function roomKey(room: string) {
  if (!/^probe-[a-f0-9]{12}$/.test(room)) throw new Error("Invalid probe room");
  return room;
}

export const append = mutation({
  args: { ...drawingFields, room: v.string() },
  returns: v.number(),
  handler: async (ctx, { room, ...drawing }) => {
    const key = roomKey(room);
    if (!parseClientMsg(JSON.stringify({ t: "send", ...drawing }))) throw new Error("Invalid probe drawing");
    const prior = await ctx.db.query("drawings")
      .withIndex("by_room_and_id", (q) => q.eq("room", key).eq("id", drawing.id)).unique();
    if (prior) return prior.seq;

    const roomState = await ctx.db.query("rooms").withIndex("by_key", (q) => q.eq("key", key)).unique();
    const seq = (roomState?.seq ?? 0) + 1;
    if (roomState) await ctx.db.patch("rooms", roomState._id, { seq });
    else await ctx.db.insert("rooms", { key, seq });
    await ctx.db.insert("drawings", { ...drawing, room: key, seq });
    return seq;
  },
});

export const tail = query({
  args: { room: v.string() },
  returns: v.array(v.object({ ...drawingFields, seq: v.number() })),
  handler: async (ctx, { room }) => {
    const rows = await ctx.db.query("drawings")
      .withIndex("by_room_and_seq", (q) => q.eq("room", roomKey(room)))
      .order("desc").take(ROOM_REPLAY_BUFFER);
    return rows.reverse().map(({ id, seq, w, h, data }) => ({ id, seq, w, h, data }));
  },
});
