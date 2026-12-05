const guestKey = "dualscreen:public-guest";
const guestChanged = "dualscreen:public-guest-changed";
export const publicCredentialFormat = /^[a-f0-9]{64}$/;

export function readPublicGuest() {
  try {
    const value = localStorage.getItem(guestKey);
    if (value && publicCredentialFormat.test(value)) return value;
  } catch { /* Storage can be unavailable in a private tab. */ }
}

export function storePublicGuest(credential: string) {
  try {
    localStorage.setItem(guestKey, credential);
    window.dispatchEvent(new Event(guestChanged));
  } catch { /* The current connection can still use its in-memory credential. */ }
}

export function subscribePublicGuest(listener: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === guestKey || event.key === null) listener();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(guestChanged, listener);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(guestChanged, listener);
  };
}

export function forgetPublicGuest(credential: string) {
  try {
    if (localStorage.getItem(guestKey) === credential) {
      localStorage.removeItem(guestKey);
      window.dispatchEvent(new Event(guestChanged));
    }
    return true;
  } catch {
    return false;
  }
}

export type GuestDeletion =
  | { outcome: "deleted" | "absent"; deviceCleared: boolean }
  | { outcome: "no_guest" | "unconfirmed" };

/** Call before clearing site data so a confirmed deletion can use the held credential. */
export async function deletePublicGuest(credential = readPublicGuest()): Promise<GuestDeletion> {
  if (!credential || !publicCredentialFormat.test(credential)) return { outcome: "no_guest" };
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 12_000);
  try {
    const response = await fetch("/api/public-rooms/delete", {
      method: "POST",
      headers: { Authorization: `Bearer ${credential}` },
      cache: "no-store",
      redirect: "error",
      signal: controller.signal,
    });
    if (response.ok) {
      const { outcome } = await response.json();
      if (outcome === "deleted" || outcome === "absent") {
        return { outcome, deviceCleared: forgetPublicGuest(credential) };
      }
    }
  } catch { /* Retain the credential when no authoritative response arrived. */ }
  finally { window.clearTimeout(timeout); }
  return { outcome: "unconfirmed" };
}
