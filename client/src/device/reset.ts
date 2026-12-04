import { uuid } from "../util/uuid";
import { PRODUCT_NAME } from "../brand";
import { canEraseDeviceData, DEVICE_LOCK, deviceResetMarker, RESET_KEY, resumeDeviceSession, takeDeviceLease } from "./session";

const INTENT = "dualscreen-device-reset-intent";
const CLOSE_OTHER_TABS = `Close the other ${PRODUCT_NAME} tabs and try again.`;

export class DeviceResetError extends Error {}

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
    if (!intent) throw new DeviceResetError(CLOSE_OTHER_TABS);
    const active = takeDeviceLease();
    if (!active) throw new DeviceResetError(CLOSE_OTHER_TABS);
    const before = deviceResetMarker();
    active.release();
    // The lock manager releases the shared lease after its callback settles.
    await active.finished;
    try {
      await locks.request(DEVICE_LOCK, { ifAvailable: true }, async (lock) => {
        if (!lock) throw new DeviceResetError(CLOSE_OTHER_TABS);
        await flush();
        localStorage.setItem(RESET_KEY, `pending:${uuid()}`);
        await navigateForReset(import.meta.env.BASE_URL);
      });
    } catch (error) {
      await resumeDeviceSession(locks);
      if (deviceResetMarker() !== before) await navigateForReset();
      throw error;
    }
  });
}

export function completeDeviceReset() {
  localStorage.setItem(RESET_KEY, `done:${uuid()}`);
}
