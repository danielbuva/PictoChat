import { uuid } from "../util/uuid";

const RESET_KEY = "pictochat:device-reset";
const LOCK = "pictochat-device-session";
const INTENT = "pictochat-device-reset-intent";
const initialMarker = marker();
let release: (() => void) | undefined;
let lease: Promise<unknown> | undefined;
let lockFailed = false;

export class DeviceResetError extends Error {}

function marker() {
  try { return localStorage.getItem(RESET_KEY); } catch { return null; }
}

export function deviceResetPending() {
  return marker()?.startsWith("pending:") === true;
}

export function canPersistDeviceProfile() {
  return !initialMarker?.startsWith("pending:") && marker() === initialMarker;
}

function hold(ready: () => void) {
  return new Promise<void>((resolve) => {
    release = resolve;
    ready();
  });
}

/** An open console leases its device data for the life of the document. */
export function openDeviceSession(mount: () => void, recover: (canClear: boolean) => Promise<void>) {
  const locks = navigator.locks;
  const fallback = () => {
    lockFailed = true;
    if (deviceResetPending()) void recover(false);
    else if (marker() !== initialMarker) location.reload();
    else mount();
  };
  if (!locks) return fallback();

  const currentLease = locks.request(LOCK, { mode: "shared" }, async () => {
    if (deviceResetPending()) return true;
    if (marker() !== initialMarker) location.reload();
    else await hold(mount);
    return false;
  });
  lease = currentLease;
  void currentLease.then((pending) => {
    if (!pending) return;
    return locks.request(LOCK, async () => {
      if (deviceResetPending()) await recover(true);
      else location.reload();
    });
  }).catch(fallback);
}

export function canEraseDeviceData() {
  return !lockFailed && !!navigator.locks;
}

function navigateForReset(url?: string): Promise<never> {
  if (url) location.replace(url);
  else location.reload();
  // Keep the lock until the old page and its workers are gone.
  return new Promise<never>(() => {});
}

/** Reserve an exclusive reset and leave the running app before touching private data. */
export async function scheduleDeviceReset(flush: () => Promise<void>) {
  const locks = navigator.locks;
  if (!canEraseDeviceData()) throw new DeviceResetError("This browser can’t lock device data for safe erasure.");
  await locks.request(INTENT, { ifAvailable: true }, async (intent) => {
    const unlock = release;
    if (!intent || !unlock) throw new DeviceResetError("Close the other PictoChat tabs and try again.");
    release = undefined;
    const before = marker();
    unlock();
    // The lock manager releases the shared lease after its callback settles.
    await lease;
    try {
      await locks.request(LOCK, { ifAvailable: true }, async (lock) => {
        if (!lock) throw new DeviceResetError("Close the other PictoChat tabs and try again.");
        await flush();
        localStorage.setItem(RESET_KEY, `pending:${uuid()}`);
        await navigateForReset(import.meta.env.BASE_URL);
      });
    } catch (error) {
      lease = locks.request(LOCK, { mode: "shared" }, () => {
        if (marker() !== before) return navigateForReset();
        return hold(() => {});
      });
      throw error;
    }
  });
}

export function completeDeviceReset() {
  localStorage.setItem(RESET_KEY, `done:${uuid()}`);
}
