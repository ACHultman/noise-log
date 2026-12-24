import type { Category, Incident } from './model.ts';
import type { DayKind, Jurisdiction, Schedule } from './rules/types.ts';
import { dayNumber, isoDate, localParts } from './time.ts';

/** A reporting period in local calendar dates, both inclusive, YYYY-MM-DD. */
export interface Period {
  from: string;
  to: string;
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function parseDate(s: string): { year: number; month: number; day: number } | null {
  const m = DATE.exec(s);
  if (m === null) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day)
    return null;
  return { year, month, day };
}

export function localDate(incident: Incident): string {
  return isoDate(localParts(Date.parse(incident.startUtc), incident.utcOffsetMinutes));
}

/** Incidents that started within the period, oldest first. */
export function inPeriod(incidents: readonly Incident[], period: Period): Incident[] {
  return incidents
    .filter((i) => {
      const d = localDate(i);
      return d >= period.from && d <= period.to;
    })
    .sort((a, b) => a.startUtc.localeCompare(b.startUtc));
}

export function daysInPeriod(period: Period): number {
  const from = parseDate(period.from);
  const to = parseDate(period.to);
  if (from === null || to === null) return 0;
  return Math.max(0, dayNumber(to) - dayNumber(from) + 1);
}

export function dayKind(date: string, weekday: number, jurisdiction: Jurisdiction): DayKind {
  const year = Number(date.slice(0, 4));
  if (weekday === 0 || jurisdiction.holidays.forYear(year).some((h) => h.date === date))
    return 'sunday-holiday';
  return weekday === 6 ? 'saturday' : 'weekday';
}

/**
 * Seconds of [startMs, endMs) that fall inside a schedule's windows, walking
 * one local day at a time so each day is judged as the kind of day it is.
 */
export function secondsInside(
  startMs: number,
  endMs: number,
  offsetMinutes: number,
  schedule: Schedule,
  jurisdiction: Jurisdiction,
): number {
  let total = 0;
  let at = startMs;
  // An entry can be at most a week long; this cannot run away.
  for (let guard = 0; at < endMs && guard < 10; guard++) {
    const local = at + offsetMinutes * 60_000;
    const midnight = at - (((local % 86_400_000) + 86_400_000) % 86_400_000);
    const nextMidnight = midnight + 86_400_000;
    const p = localParts(at, offsetMinutes);
    const windows = schedule.windows[dayKind(isoDate(p), p.weekday, jurisdiction)];
    for (const w of windows) {
      const from = Math.max(at, midnight + w.start * 60_000);
      const to = Math.min(endMs, nextMidnight, midnight + w.end * 60_000);
      if (to > from) total += (to - from) / 1000;
    }
    at = nextMidnight;
  }
  return total;
}

export function isInside(
  ms: number,
  offsetMinutes: number,
  schedule: Schedule,
  jurisdiction: Jurisdiction,
): boolean {
  const p = localParts(ms, offsetMinutes);
  return schedule.windows[dayKind(isoDate(p), p.weekday, jurisdiction)].some(
    (w) => p.minuteOfDay >= w.start && p.minuteOfDay < w.end,
  );
}

export interface Classified {
  dayKind: DayKind;
  /** The incident began in the by-law's night hours. */
  startedInQuietHours: boolean;
  /** Seconds of it inside those hours. */
  quietSeconds: number;
  /** For construction only: seconds outside the hours the by-law permits construction noise. Null otherwise. */
  outsideConstructionSeconds: number | null;
}

export function classify(incident: Incident, jurisdiction: Jurisdiction): Classified {
  const start = Date.parse(incident.startUtc);
  const end = Math.max(start, Date.parse(incident.endUtc));
  const offset = incident.utcOffsetMinutes;
  const p = localParts(start, offset);
  const quietSeconds = secondsInside(start, end, offset, jurisdiction.quietHours, jurisdiction);
  return {
    dayKind: dayKind(isoDate(p), p.weekday, jurisdiction),
    startedInQuietHours: isInside(start, offset, jurisdiction.quietHours, jurisdiction),
    quietSeconds,
    outsideConstructionSeconds:
      incident.category === 'construction'
        ? Math.max(
            0,
            (end - start) / 1000 -
              secondsInside(start, end, offset, jurisdiction.constructionHours, jurisdiction),
          )
        : null,
  };
}

export interface HourBucket {
  hour: number;
  /** Incidents that started in this hour. */
  started: number;
  /** Seconds of incident time that fell in this hour, on any day. */
  seconds: number;
}

/** Incident time by local hour of day, 0 to 23. */
export function byHour(incidents: readonly Incident[]): HourBucket[] {
  const buckets: HourBucket[] = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    started: 0,
    seconds: 0,
  }));
  for (const incident of incidents) {
    const start = Date.parse(incident.startUtc);
    const end = Math.max(start, Date.parse(incident.endUtc));
    const offset = incident.utcOffsetMinutes;
    (buckets[localParts(start, offset).hour] as HourBucket).started++;
    let at = start;
    for (let guard = 0; at < end && guard < 24 * 8; guard++) {
      const local = at + offset * 60_000;
      const nextHour = at + (3_600_000 - (((local % 3_600_000) + 3_600_000) % 3_600_000));
      const to = Math.min(end, nextHour);
      (buckets[localParts(at, offset).hour] as HourBucket).seconds += (to - at) / 1000;
      at = to;
    }
  }
  return buckets;
}

export interface Totals {
  incidents: number;
  measured: number;
  manual: number;
  withClip: number;
  totalSeconds: number;
  longestSeconds: number;
  medianSeconds: number;
  /** Distinct local dates with at least one incident. */
  daysWithIncidents: number;
  daysInPeriod: number;
  startedInQuietHours: number;
  quietSeconds: number;
  constructionIncidents: number;
  /** Construction incidents with any time outside permitted construction hours. */
  constructionOutsideHours: number;
  constructionOutsideSeconds: number;
  byCategory: { category: Category; incidents: number; seconds: number }[];
}

export function totals(
  incidents: readonly Incident[],
  period: Period,
  jurisdiction: Jurisdiction,
): Totals {
  const durations = incidents.map((i) => i.durationSeconds).sort((a, b) => a - b);
  const mid = Math.floor(durations.length / 2);
  const median =
    durations.length === 0
      ? 0
      : durations.length % 2 === 1
        ? (durations[mid] as number)
        : ((durations[mid - 1] as number) + (durations[mid] as number)) / 2;
  const categories = new Map<Category, { incidents: number; seconds: number }>();
  let startedInQuietHours = 0;
  let quietSeconds = 0;
  let constructionIncidents = 0;
  let constructionOutsideHours = 0;
  let constructionOutsideSeconds = 0;
  for (const incident of incidents) {
    const c = classify(incident, jurisdiction);
    if (c.startedInQuietHours) startedInQuietHours++;
    quietSeconds += c.quietSeconds;
    if (c.outsideConstructionSeconds !== null) {
      constructionIncidents++;
      if (c.outsideConstructionSeconds > 0) constructionOutsideHours++;
      constructionOutsideSeconds += c.outsideConstructionSeconds;
    }
    const entry = categories.get(incident.category) ?? { incidents: 0, seconds: 0 };
    entry.incidents++;
    entry.seconds += incident.durationSeconds;
    categories.set(incident.category, entry);
  }
  return {
    incidents: incidents.length,
    measured: incidents.filter((i) => i.kind === 'measured').length,
    manual: incidents.filter((i) => i.kind === 'manual').length,
    withClip: incidents.filter((i) => i.clip !== null).length,
    totalSeconds: durations.reduce((t, d) => t + d, 0),
    longestSeconds: durations[durations.length - 1] ?? 0,
    medianSeconds: median,
    daysWithIncidents: new Set(incidents.map(localDate)).size,
    daysInPeriod: daysInPeriod(period),
    startedInQuietHours,
    quietSeconds,
    constructionIncidents,
    constructionOutsideHours,
    constructionOutsideSeconds,
    byCategory: [...categories.entries()]
      .map(([category, v]) => ({ category, ...v }))
      .sort((a, b) => b.incidents - a.incidents || a.category.localeCompare(b.category)),
  };
}
