import type { Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { digestIsValid, fail, requirePublicDataAvailable } from "./policy";

export async function hashCredential(credential: string) {
  if (!digestIsValid(credential)) fail("invalid_credential");
  const bytes = new TextEncoder().encode(credential);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function lookupGuest(ctx: QueryCtx, credentialHash: string) {
  return ctx.db.query("guests")
    .withIndex("by_credentialHash", (q) => q.eq("credentialHash", credentialHash))
    .unique();
}

export async function requireGuest(ctx: QueryCtx, credential: string) {
  requirePublicDataAvailable();
  const guest = await lookupGuest(ctx, await hashCredential(credential));
  if (!guest || guest.deleted) fail("invalid_credential");
  return guest;
}

export function requireEligibleGuest(guest: { expiresAt: number; suspendedUntil?: number; deleted?: boolean }, now: number) {
  if (guest.suspendedUntil !== undefined && guest.suspendedUntil > now) fail("suspended");
  if (guest.deleted || guest.expiresAt <= now) fail("invalid_credential");
}

export function findMember(ctx: QueryCtx, guestId: Id<"guests">) {
  return ctx.db.query("members").withIndex("by_guestId", (q) => q.eq("guestId", guestId)).unique();
}

export function findPreference(ctx: QueryCtx, guestId: Id<"guests">, targetGuestId: Id<"guests">) {
  return ctx.db.query("preferences")
    .withIndex("by_guestId_and_targetGuestId", (q) => q.eq("guestId", guestId).eq("targetGuestId", targetGuestId))
    .unique();
}

export async function requireMember(ctx: QueryCtx, credential: string, lease: string, now: number) {
  const guest = await requireGuest(ctx, credential);
  requireEligibleGuest(guest, now);
  const member = await findMember(ctx, guest._id);
  if (!member || member.lease !== lease || member.expiresAt <= now) fail("not_in_room");
  return member;
}
