import { ROOM_NAMES } from "@pictochat/shared";
import { useStore } from "../../store/profile";
import { PRIVATE_SAFETY_PREFIX } from "../../device/keys";
import { virtualNow } from "../../os/time";
import { ChatNet } from "./net";

/** A private session can hold four rooms. A missing room points to the lobby. */
export interface Invitation {
  code: string;
  room: number | null;
}

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const SESSION_CODE = /^[A-Za-z0-9_-]{3,32}$/;

export function newSessionCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("");
}

function roomIndex(value: string) {
  return ROOM_NAMES.findIndex((name) => name === value.toUpperCase());
}

export function parseInvitationCode(value: string): Invitation | null {
  const [code, name, ...extra] = value.trim().split(":");
  if (extra.length || !SESSION_CODE.test(code)) return null;
  const room = name === undefined ? null : roomIndex(name);
  return room === -1 ? null : { code: code.toUpperCase(), room };
}

export function readRoomInvitation(): (Invitation & { room: number }) | null {
  const params = new URLSearchParams(location.search);
  const code = params.get("s");
  const names = params.getAll("r");
  if (!code || !SESSION_CODE.test(code) || names.length !== 1) return null;
  const room = roomIndex(names[0]);
  return room < 0 ? null : { code: code.toUpperCase(), room };
}

/** Set a session explicitly and consume any room invitation in this tab. */
export function setSessionCode(code: string) {
  const url = new URL(location.href);
  url.searchParams.set("s", code);
  url.searchParams.delete("r");
  history.replaceState(history.state, "", url);
}

export function currentSessionCode(): string {
  const q = new URLSearchParams(location.search).get("s");
  if (q && SESSION_CODE.test(q)) return q.toUpperCase();
  const code = newSessionCode();
  setSessionCode(code);
  return code;
}

export function inviteUrl(code = currentSessionCode(), room: number | null = null) {
  const url = new URL(location.origin + location.pathname);
  url.searchParams.set("s", code);
  if (room !== null) url.searchParams.set("r", ROOM_NAMES[room]);
  return url.toString();
}

let net: ChatNet | null = null;
let unsubscribeProfile: (() => void) | null = null;

/** One connection per page; survives app switches and console-model changes. */
export function getNet(): ChatNet {
  if (!net) {
    const code = currentSessionCode();
    net = new ChatNet(code, () => {
      const p = useStore.getState().profile;
      return { nickname: p.nickname, color: p.color, message: p.message };
    }, () => {
      const { profile, settings } = useStore.getState();
      const today = virtualNow(settings.clockOffsetMs);
      return today.getMonth() + 1 === profile.birthMonth && today.getDate() === profile.birthDay;
    }, async () => {
      try {
        const { openPrivateSafety } = await import("./privateSafety");
        return await openPrivateSafety(code);
      } catch (error) {
        let known = false;
        try { known = Boolean(localStorage.getItem(PRIVATE_SAFETY_PREFIX + code)); } catch {}
        if (known) throw error;
        return null;
      }
    });
    // Keep the server in sync when the user edits their public profile in settings.
    let prev = useStore.getState().profile;
    unsubscribeProfile = useStore.subscribe((s) => {
      if (s.profile.nickname !== prev.nickname || s.profile.color !== prev.color || s.profile.message !== prev.message) {
        net?.updateProfile();
      }
      prev = s.profile;
    });
  }
  return net;
}

export function closeNet() {
  const connection = net;
  net = null;
  unsubscribeProfile?.();
  unsubscribeProfile = null;
  connection?.shutdown();
}

/** The live connection if PictoChat has opened one; never creates a connection. */
export function currentNet(): ChatNet | null {
  return net;
}
