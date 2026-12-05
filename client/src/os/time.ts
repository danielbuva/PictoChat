/**
 * Virtual console clock + calendar math. Pure (no DOM, no store) so it is unit-testable.
 *
 * Like the real handheld, the console keeps its own clock which the user can
 * set in Settings → Clock. We store it as an offset (ms) from the host's real
 * time, so the virtual clock keeps ticking without anything running.
 */

export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function virtualNow(offsetMs: number, realMs = Date.now()): Date {
  return new Date(realMs + offsetMs);
}

/** Offset that makes the virtual clock read `target` at real instant `realMs`. */
export function offsetFor(target: Date, realMs = Date.now()): number {
  return target.getTime() - realMs;
}

/** `base` with its calendar date replaced (local time), keeping the time of day. Day is clamped to the month. */
export function withDate(base: Date, year: number, month0: number, day: number): Date {
  const d = new Date(base.getTime());
  d.setDate(1);
  d.setFullYear(year, month0, Math.min(day, daysInMonth(year, month0)));
  return d;
}

/** `base` with its time of day replaced (local time); seconds reset like the firmware does. */
export function withTime(base: Date, hour: number, minute: number): Date {
  const d = new Date(base.getTime());
  d.setHours(hour, minute, 0, 0);
  return d;
}

export function daysInMonth(year: number, month0: number): number {
  return new Date(year, month0 + 1, 0).getDate();
}

/** Weekday (0 = Sunday) of the 1st of the month. */
export function firstWeekday(year: number, month0: number): number {
  return new Date(year, month0, 1).getDay();
}

/**
 * Month view as weeks × 7 cells (Sunday first); 0 = blank cell.
 * Returns only as many weeks as needed (4–6).
 */
export function monthGrid(year: number, month0: number): number[][] {
  const first = firstWeekday(year, month0);
  const days = daysInMonth(year, month0);
  const weeks: number[][] = [];
  const total = Math.ceil((first + days) / 7) * 7;
  for (let i = 0; i < total; i++) {
    if (i % 7 === 0) weeks.push([]);
    const d = i - first + 1;
    weeks[weeks.length - 1].push(d >= 1 && d <= days ? d : 0);
  }
  return weeks;
}

/** Wrap a value into [min, max] (inclusive), as the firmware spinners do. */
export function wrap(v: number, min: number, max: number): number {
  const span = max - min + 1;
  return ((((v - min) % span) + span) % span) + min;
}

export const pad2 = (n: number) => String(n).padStart(2, "0");

export interface Alarm {
  enabled: boolean;
  hour: number;
  minute: number;
}

/** Key identifying one alarm firing (a given minute of a given day). */
export function alarmKey(now: Date): string {
  return `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()} ${now.getHours()}:${now.getMinutes()}`;
}

/** If the alarm should start ringing now, returns its firing key; null otherwise or if it already fired. */
export function alarmDue(alarm: Alarm, now: Date, lastFiredKey: string | null): string | null {
  if (!alarm.enabled) return null;
  if (now.getHours() !== alarm.hour || now.getMinutes() !== alarm.minute) return null;
  const key = alarmKey(now);
  return key === lastFiredKey ? null : key;
}
