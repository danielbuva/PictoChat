export const RESET_KEY = "dualscreen:device-reset";
export const DEVICE_LOCK = "dualscreen-device-session";
const initialMarker = deviceResetMarker();
let lease: DeviceLease | undefined;
let lockFailed = false;

export function deviceResetMarker() {
  try { return localStorage.getItem(RESET_KEY); } catch { return null; }
}

export function deviceResetPending() {
  return deviceResetMarker()?.startsWith("pending:") === true;
}

export function canPersistDeviceProfile() {
  return !initialMarker?.startsWith("pending:") && deviceResetMarker() === initialMarker;
}

interface DeviceLease {
  release(): void;
  finished: Promise<unknown>;
}

declare global {
  interface Window {
    __dualscreenDeviceLease?: Promise<DeviceLease>;
  }
}

function requestLease(locks: LockManager) {
  return new Promise<DeviceLease>((resolve, reject) => {
    const finished = locks.request(DEVICE_LOCK, { mode: "shared" }, () =>
      new Promise<void>((release) => resolve({ release, finished })));
    void finished.catch(reject);
  });
}

/** An open console leases its device data for the life of the document. */
export function openDeviceSession(mount: () => void, recover: (canClear: boolean) => Promise<void>) {
  const locks = navigator.locks;
  const fallback = () => {
    lockFailed = true;
    if (deviceResetPending()) void recover(false);
    else if (deviceResetMarker() !== initialMarker) location.reload();
    else mount();
  };
  if (!locks) return fallback();

  // Production starts the same request while the entry module is still loading.
  const opening = window.__dualscreenDeviceLease ?? requestLease(locks);
  void opening.then(async (active) => {
    if (!deviceResetPending() && deviceResetMarker() === initialMarker) {
      lease = active;
      mount();
      return;
    }
    active.release();
    await active.finished;
    if (!deviceResetPending()) return location.reload();
    await locks.request(DEVICE_LOCK, async () => {
      if (deviceResetPending()) await recover(true);
      else location.reload();
    });
  }).catch(fallback);
}

export function canEraseDeviceData() {
  return !lockFailed && !!navigator.locks;
}

export function takeDeviceLease() {
  const active = lease;
  lease = undefined;
  return active;
}

export async function resumeDeviceSession(locks: LockManager) {
  lease = await requestLease(locks);
}
