import { duration, prefersReducedMotion } from "../../motion/tokens";
import { alarmDue, type Alarm } from "../time";

let lastAlarmKey: string | null = null;

/** Both home menus share the same once-per-minute alarm latch. */
export class MenuAlarm {
  #minute = -1;
  #remaining = 0;
  #beep = 0;

  get ringing() {
    return this.#remaining > 0;
  }

  get pulse() {
    return this.#beep > 1 - duration.instant / 1000 && !prefersReducedMotion();
  }

  dismiss() {
    const wasRinging = this.ringing;
    this.#remaining = 0;
    return wasRinging;
  }

  frame(alarm: Alarm, now: Date, dt: number, awake: boolean) {
    const minute = Math.floor(now.getTime() / 60000);
    if (minute !== this.#minute) {
      this.#minute = minute;
      const key = alarmDue(alarm, now, lastAlarmKey);
      if (key) {
        lastAlarmKey = key;
        this.#remaining = 60;
        this.#beep = 0;
      }
    }
    if (!this.ringing) return false;
    this.#remaining -= dt;
    this.#beep -= dt;
    if (this.#beep > 0 || !awake) return false;
    this.#beep = 1;
    return true;
  }
}
