import { useStore } from "../../store/profile";
import { virtualNow } from "../../os/time";
import { ChatNet } from "./net";

/**
 * Invite sessions: the URL carries the session code (`/#/s/CODE` or `?s=CODE`).
 * A visitor without one gets a fresh private code, so sharing the URL is the invite.
 */
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function newSessionCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("");
}

export function currentSessionCode(): string {
  const q = new URLSearchParams(location.search).get("s");
  if (q && /^[A-Za-z0-9_-]{3,32}$/.test(q)) return q.toUpperCase();
  const code = newSessionCode();
  const url = new URL(location.href);
  url.searchParams.set("s", code);
  history.replaceState(null, "", url);
  return code;
}

export function inviteUrl(code = currentSessionCode()) {
  const url = new URL(location.origin + location.pathname);
  url.searchParams.set("s", code);
  return url.toString();
}

let net: ChatNet | null = null;
let unsubscribeProfile: (() => void) | null = null;

/** One connection per page; survives app switches and console-model changes. */
export function getNet(): ChatNet {
  if (!net) {
    net = new ChatNet(currentSessionCode(), () => {
      const p = useStore.getState().profile;
      return { nickname: p.nickname, color: p.color, message: p.message };
    }, () => {
      const { hardware, profile, settings } = useStore.getState();
      if (hardware.model !== "dsi" && hardware.model !== "dsixl") return false;
      const today = virtualNow(settings.clockOffsetMs);
      return today.getMonth() + 1 === profile.birthMonth && today.getDate() === profile.birthDay;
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
