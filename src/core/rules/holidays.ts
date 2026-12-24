import type { Holiday } from './types.ts';

const pad = (n: number): string => String(n).padStart(2, '0');
const iso = (y: number, m: number, d: number): string => `${y}-${pad(m)}-${pad(d)}`;

/** Easter Sunday in the Gregorian calendar (the anonymous algorithm), as [month, day]. */
export function easter(year: number): [number, number] {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return [month, day];
}

function shift(year: number, month: number, day: number, days: number): string {
  const d = new Date(Date.UTC(year, month - 1, day + days));
  return iso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/** The nth given weekday (0 Sunday) of a month. */
function nth(year: number, month: number, weekday: number, n: number): string {
  const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  return iso(year, month, 1 + ((weekday - first + 7) % 7) + (n - 1) * 7);
}

/** The Monday before 25 May. */
function victoriaDay(year: number): string {
  const may24 = new Date(Date.UTC(year, 4, 24)).getUTCDay();
  return iso(year, 5, 24 - ((may24 + 6) % 7));
}

/**
 * The holidays named in the definition of "holiday" in Vancouver's Noise
 * Control By-law, s. 1.2, for one year. Sundays are holidays too and are
 * handled by the day of the week.
 *
 * Two limits. Paragraph (d) of the definition covers any day proclaimed as a
 * public holiday; of those only Thanksgiving, which is proclaimed every year,
 * is listed here. And each holiday is taken on its calendar date: the by-law
 * names the days and says nothing about a day in lieu when one falls on a
 * weekend, so none is assumed.
 */
export function vancouverHolidays(year: number): Holiday[] {
  const [em, ed] = easter(year);
  return [
    { date: iso(year, 1, 1), name: "New Year's Day" },
    { date: nth(year, 2, 1, 3), name: 'Family Day' },
    { date: shift(year, em, ed, -2), name: 'Good Friday' },
    { date: shift(year, em, ed, 1), name: 'Easter Monday' },
    { date: victoriaDay(year), name: 'Victoria Day' },
    { date: iso(year, 7, 1), name: 'Canada Day' },
    { date: nth(year, 8, 1, 1), name: 'British Columbia Day' },
    { date: nth(year, 9, 1, 1), name: 'Labour Day' },
    { date: iso(year, 9, 30), name: 'National Day for Truth and Reconciliation' },
    { date: nth(year, 10, 1, 2), name: 'Thanksgiving Day' },
    { date: iso(year, 11, 11), name: 'Remembrance Day' },
    { date: iso(year, 12, 25), name: 'Christmas Day' },
    { date: iso(year, 12, 26), name: 'December 26' },
  ];
}
