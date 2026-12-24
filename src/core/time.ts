/**
 * Local time from a UTC instant and a stored offset.
 *
 * Every entry stores the UTC instant and the device's offset from UTC at that
 * instant. Local wall-clock time is worked out from those two numbers, so a
 * report reads the same on any machine in any zone, and nothing here depends
 * on the zone of whoever is reading.
 */

export interface LocalParts {
  year: number;
  month: number; // 1..12
  day: number;
  hour: number;
  minute: number;
  second: number;
  /** 0 Sunday .. 6 Saturday. */
  weekday: number;
  /** Minutes since local midnight. */
  minuteOfDay: number;
}

export function localParts(utcMs: number, offsetMinutes: number): LocalParts {
  const d = new Date(utcMs + offsetMinutes * 60_000);
  const hour = d.getUTCHours();
  const minute = d.getUTCMinutes();
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour,
    minute,
    second: d.getUTCSeconds(),
    weekday: d.getUTCDay(),
    minuteOfDay: hour * 60 + minute,
  };
}

const pad = (n: number, width = 2): string => String(n).padStart(width, '0');

export const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;
const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

/** 2026-03-01 */
export function isoDate(p: LocalParts): string {
  return `${pad(p.year, 4)}-${pad(p.month)}-${pad(p.day)}`;
}

/** 06:02 */
export function hhmm(p: LocalParts): string {
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

/** 06:02:11 */
export function hhmmss(p: LocalParts): string {
  return `${hhmm(p)}:${pad(p.second)}`;
}

/** Sun 1 Mar 2026 */
export function longDate(p: LocalParts): string {
  return `${WEEKDAYS_SHORT[p.weekday] as string} ${p.day} ${MONTHS_SHORT[p.month - 1] as string} ${p.year}`;
}

/** UTC-08:00 */
export function offsetLabel(offsetMinutes: number): string {
  const sign = offsetMinutes < 0 ? '-' : '+';
  const abs = Math.abs(offsetMinutes);
  return `UTC${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

/** 2026-03-01T06:02:11-08:00 */
export function isoLocal(utcMs: number, offsetMinutes: number): string {
  const p = localParts(utcMs, offsetMinutes);
  return `${isoDate(p)}T${hhmmss(p)}${offsetLabel(offsetMinutes).slice(3)}`;
}

/** 1 h 05 min, 12 min 30 s, 45 s */
export function duration(seconds: number): string {
  const s = Math.round(seconds);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return s % 60 === 0 ? `${m} min` : `${m} min ${pad(s % 60)} s`;
  return `${Math.floor(m / 60)} h ${pad(m % 60)} min`;
}

/** 22:00 as "10 pm", 7:30 as "7:30 am". For prose about rules. */
export function clock12(minuteOfDay: number): string {
  const m = ((minuteOfDay % 1440) + 1440) % 1440;
  const h24 = Math.floor(m / 60);
  const min = m % 60;
  const h = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h}${min === 0 ? '' : `:${pad(min)}`} ${h24 < 12 ? 'am' : 'pm'}`;
}

/** Days since 1970-01-01 of a local calendar date. Good for counting days in a period. */
export function dayNumber(p: { year: number; month: number; day: number }): number {
  return Math.floor(Date.UTC(p.year, p.month - 1, p.day) / 86_400_000);
}
