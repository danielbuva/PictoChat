import { describe, expect, it } from "vitest";
import {
  alarmDue,
  daysInMonth,
  firstWeekday,
  monthGrid,
  offsetFor,
  virtualNow,
  withDate,
  withTime,
  wrap,
} from "../../../client/src/os/time";

describe("virtual clock offset", () => {
  it("round-trips: the virtual clock reads the target at the moment it was set", () => {
    const real = Date.UTC(2026, 11, 1, 12, 0, 0);
    const target = new Date(2031, 4, 17, 8, 30);
    const off = offsetFor(target, real);
    expect(virtualNow(off, real).getTime()).toBe(target.getTime());
    // ...and keeps ticking with real time.
    expect(virtualNow(off, real + 61_000).getTime()).toBe(target.getTime() + 61_000);
  });

  it("zero offset is real time", () => {
    expect(virtualNow(0, 1234).getTime()).toBe(1234);
  });

  it("withTime keeps the date and resets seconds", () => {
    const base = new Date(2026, 0, 31, 23, 59, 42, 500);
    const d = withTime(base, 7, 5);
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds()]).toEqual([
      2026, 0, 31, 7, 5, 0, 0,
    ]);
  });

  it("withDate keeps the time of day and clamps the day to the month", () => {
    const base = new Date(2026, 0, 31, 13, 45, 10);
    const d = withDate(base, 2027, 1, 31);
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()]).toEqual([2027, 1, 28, 13, 45]);
    const leap = withDate(base, 2028, 1, 29);
    expect(leap.getDate()).toBe(29);
  });
});

describe("calendar math", () => {
  it("days in month incl. leap years", () => {
    expect(daysInMonth(2026, 1)).toBe(28);
    expect(daysInMonth(2024, 1)).toBe(29);
    expect(daysInMonth(2000, 1)).toBe(29);
    expect(daysInMonth(2100, 1)).toBe(28);
    expect(daysInMonth(2026, 11)).toBe(31);
    expect(daysInMonth(2026, 3)).toBe(30);
  });

  it("first weekday", () => {
    expect(firstWeekday(2026, 11)).toBe(2); // 1 Dec 2026 is a Tuesday
    expect(firstWeekday(2026, 1)).toBe(0); // 1 Feb 2026 is a Sunday
  });

  it("month grid is Sunday-first weeks with blanks", () => {
    const dec = monthGrid(2026, 11);
    expect(dec).toHaveLength(5);
    expect(dec[0]).toEqual([0, 0, 1, 2, 3, 4, 5]);
    expect(dec[4]).toEqual([27, 28, 29, 30, 31, 0, 0]);
    // Feb 2026 starts on Sunday and has 28 days: exactly 4 weeks.
    const feb = monthGrid(2026, 1);
    expect(feb).toHaveLength(4);
    expect(feb.flat().filter(Boolean)).toHaveLength(28);
    // A 6-week month (Aug 2026 starts Saturday, 31 days).
    expect(monthGrid(2026, 7)).toHaveLength(6);
  });

  it("wrap behaves like the firmware spinners", () => {
    expect(wrap(13, 1, 12)).toBe(1);
    expect(wrap(0, 1, 12)).toBe(12);
    expect(wrap(-1, 0, 59)).toBe(59);
    expect(wrap(60, 0, 59)).toBe(0);
    expect(wrap(5, 0, 23)).toBe(5);
  });
});

describe("alarm", () => {
  const alarm = { enabled: true, hour: 7, minute: 30 };
  it("fires once in its minute", () => {
    const now = new Date(2026, 11, 1, 7, 30, 5);
    const key = alarmDue(alarm, now, null);
    expect(key).toBeTruthy();
    expect(alarmDue(alarm, new Date(2026, 11, 1, 7, 30, 40), key)).toBeNull();
    // Next day it fires again.
    expect(alarmDue(alarm, new Date(2026, 11, 2, 7, 30, 0), key)).toBeTruthy();
  });
  it("does not fire when off or at another time", () => {
    expect(alarmDue({ ...alarm, enabled: false }, new Date(2026, 11, 1, 7, 30), null)).toBeNull();
    expect(alarmDue(alarm, new Date(2026, 11, 1, 7, 31), null)).toBeNull();
  });
});
