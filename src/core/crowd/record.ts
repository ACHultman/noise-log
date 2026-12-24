import { VANCOUVER_LOCAL_AREAS, type ContributionRecord } from '../contribution.ts';
import { CATEGORIES, type Category } from '../model.ts';

/**
 * The crowd record: what would leave the device if the shared map were
 * switched on and its owner chose to send an entry.
 *
 * It is a further reduction of the contribution record in ../contribution.ts.
 * The date becomes a month, the hour becomes one of four parts of the day,
 * the weekday becomes weekday or weekend, the duration becomes one of three
 * lengths, and every level, band, device and processing field is dropped.
 * docs/crowd-map-proposal.md gives the reason for each choice.
 *
 * This file is the single definition of the wire format. The device builds
 * records with it, the backend validates with it, and the tests that watch
 * what leaves the device check against it.
 */
export const SUBMISSION_FORMAT = 'noise-log-crowd-submission';
export const DELETION_FORMAT = 'noise-log-crowd-deletion';
export const CROWD_VERSION = 1;

export const DAY_PARTS = ['night', 'morning', 'afternoon', 'evening'] as const;
export type DayPart = (typeof DAY_PARTS)[number];

export const DAY_PART_LABEL: Record<DayPart, string> = {
  night: 'Night, 10 pm to 7 am',
  morning: 'Morning, 7 am to noon',
  afternoon: 'Afternoon, noon to 6 pm',
  evening: 'Evening, 6 pm to 10 pm',
};

/** Night is the by-law's weekday night: 10 pm to 7 am. */
export function dayPart(hour: number): DayPart {
  if (hour >= 22 || hour < 7) return 'night';
  if (hour < 12) return 'morning';
  if (hour < 18) return 'afternoon';
  return 'evening';
}

export const DAY_TYPES = ['weekday', 'weekend'] as const;
export type DayType = (typeof DAY_TYPES)[number];

export const DAY_TYPE_LABEL: Record<DayType, string> = {
  weekday: 'Monday to Friday',
  weekend: 'Saturday and Sunday',
};

/** 0 Sunday to 6 Saturday. */
export const dayType = (weekday: number): DayType =>
  weekday === 0 || weekday === 6 ? 'weekend' : 'weekday';

export const LENGTHS = ['under-5-min', '5-to-60-min', 'over-1-h'] as const;
export type Length = (typeof LENGTHS)[number];

export const LENGTH_LABEL: Record<Length, string> = {
  'under-5-min': 'Under 5 minutes',
  '5-to-60-min': '5 minutes to an hour',
  'over-1-h': 'Over an hour',
};

export function lengthOf(duration: ContributionRecord['duration']): Length {
  if (duration === 'under-1-min' || duration === '1-to-5-min') return 'under-5-min';
  if (duration === '5-to-15-min' || duration === '15-to-60-min') return '5-to-60-min';
  return 'over-1-h';
}

export type AreaName = (typeof VANCOUVER_LOCAL_AREAS)[number];

/** One entry, as sent. Six fields. */
export interface CrowdRecord {
  /**
   * A random handle made on the device for this one record. The backend keeps
   * only its SHA-256. It lets a retry be recognised and one record be deleted.
   * It is not the entry's id and cannot be turned into it.
   */
  rid: string;
  dayType: DayType;
  dayPart: DayPart;
  category: Category;
  length: Length;
  /** true: logged with the microphone while it happened. false: typed in from memory. */
  measured: boolean;
}

export const RECORD_KEYS = ['rid', 'dayType', 'dayPart', 'category', 'length', 'measured'] as const;

/** One request: records from one device, for one month and one area. */
export interface Submission {
  format: typeof SUBMISSION_FORMAT;
  version: typeof CROWD_VERSION;
  /** YYYY-MM, local to the device. */
  month: string;
  area: AreaName;
  /**
   * A value derived on the device from a secret that never leaves it, different
   * for every month. The backend keeps only its SHA-256.
   */
  pseudonym: string;
  records: CrowdRecord[];
}

export const SUBMISSION_KEYS = [
  'format',
  'version',
  'month',
  'area',
  'pseudonym',
  'records',
] as const;

export interface DeletionItem {
  pseudonym: string;
  /** Only these records. Left out: everything sent under the pseudonym. */
  rids?: string[];
}

export interface Deletion {
  format: typeof DELETION_FORMAT;
  version: typeof CROWD_VERSION;
  items: DeletionItem[];
}

/** Limits the device keeps to and the backend enforces. */
export const LIMITS = {
  /** Records in one request. */
  batch: 20,
  /** Records one pseudonym may send on one day. */
  perDay: 20,
  /** Records one pseudonym may hold for one month. */
  perMonth: 60,
  /** Pseudonyms in one deletion request. */
  deletionItems: 12,
  /** Bytes in a request body. */
  bodyBytes: 8192,
} as const;

/** 32 bytes as unpadded base64url. */
export const PSEUDONYM_PATTERN = /^[A-Za-z0-9_-]{43}$/;
/** 16 bytes as unpadded base64url. */
export const RID_PATTERN = /^[A-Za-z0-9_-]{22}$/;
export const MONTH_PATTERN = /^20\d\d-(0[1-9]|1[0-2])$/;

export type Parsed<T> = { ok: true; value: T } | { ok: false; reason: string };

const fail = (reason: string): { ok: false; reason: string } => ({ ok: false, reason });

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}

function exactKeys(
  o: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[] = [],
): boolean {
  const keys = Object.keys(o);
  return (
    required.every((k) => Object.hasOwn(o, k)) &&
    keys.every((k) => required.includes(k) || optional.includes(k))
  );
}

function oneOf<T extends string>(value: unknown, list: readonly T[]): value is T {
  return typeof value === 'string' && (list as readonly string[]).includes(value);
}

export function parseRecord(value: unknown): Parsed<CrowdRecord> {
  if (!isPlainObject(value)) return fail('a record is not an object');
  if (!exactKeys(value, RECORD_KEYS)) return fail('a record has a missing or an unknown field');
  const { rid, dayType: dt, dayPart: dp, category, length, measured } = value;
  if (typeof rid !== 'string' || !RID_PATTERN.test(rid)) return fail('rid');
  if (!oneOf(dt, DAY_TYPES)) return fail('dayType');
  if (!oneOf(dp, DAY_PARTS)) return fail('dayPart');
  if (!oneOf(category, CATEGORIES)) return fail('category');
  if (!oneOf(length, LENGTHS)) return fail('length');
  if (typeof measured !== 'boolean') return fail('measured');
  return { ok: true, value: { rid, dayType: dt, dayPart: dp, category, length, measured } };
}

/**
 * Strict: a submission with any field this file does not name is refused, so
 * a later version of the app cannot start sending more without this changing.
 */
export function parseSubmission(value: unknown): Parsed<Submission> {
  if (!isPlainObject(value)) return fail('not an object');
  if (!exactKeys(value, SUBMISSION_KEYS)) return fail('a missing or an unknown field');
  if (value['format'] !== SUBMISSION_FORMAT) return fail('format');
  if (value['version'] !== CROWD_VERSION) return fail('version');
  const { month, area, pseudonym, records } = value;
  if (typeof month !== 'string' || !MONTH_PATTERN.test(month)) return fail('month');
  if (!oneOf(area, VANCOUVER_LOCAL_AREAS)) return fail('area');
  if (typeof pseudonym !== 'string' || !PSEUDONYM_PATTERN.test(pseudonym)) return fail('pseudonym');
  if (!Array.isArray(records) || records.length === 0 || records.length > LIMITS.batch)
    return fail('records');
  const parsed: CrowdRecord[] = [];
  const seen = new Set<string>();
  for (const r of records as unknown[]) {
    const p = parseRecord(r);
    if (!p.ok) return p;
    if (seen.has(p.value.rid)) return fail('the same rid twice');
    seen.add(p.value.rid);
    parsed.push(p.value);
  }
  return {
    ok: true,
    value: {
      format: SUBMISSION_FORMAT,
      version: CROWD_VERSION,
      month,
      area,
      pseudonym,
      records: parsed,
    },
  };
}

export function parseDeletion(value: unknown): Parsed<Deletion> {
  if (!isPlainObject(value)) return fail('not an object');
  if (!exactKeys(value, ['format', 'version', 'items'])) return fail('a missing or unknown field');
  if (value['format'] !== DELETION_FORMAT) return fail('format');
  if (value['version'] !== CROWD_VERSION) return fail('version');
  const items = value['items'];
  if (!Array.isArray(items) || items.length === 0 || items.length > LIMITS.deletionItems)
    return fail('items');
  const out: DeletionItem[] = [];
  for (const item of items as unknown[]) {
    if (!isPlainObject(item) || !exactKeys(item, ['pseudonym'], ['rids'])) return fail('an item');
    const { pseudonym, rids } = item;
    if (typeof pseudonym !== 'string' || !PSEUDONYM_PATTERN.test(pseudonym))
      return fail('pseudonym');
    if (rids === undefined) {
      out.push({ pseudonym });
      continue;
    }
    if (!Array.isArray(rids) || rids.length === 0 || rids.length > LIMITS.perMonth)
      return fail('rids');
    const list: string[] = [];
    for (const rid of rids as unknown[]) {
      if (typeof rid !== 'string' || !RID_PATTERN.test(rid)) return fail('rid');
      list.push(rid);
    }
    out.push({ pseudonym, rids: list });
  }
  return { ok: true, value: { format: DELETION_FORMAT, version: CROWD_VERSION, items: out } };
}

/** The part of a contribution record that survives, without the handle. */
export type Reduced = Omit<CrowdRecord, 'rid'> & { month: string };

/** Cut a contribution record down to what would be sent. */
export function reduce(record: ContributionRecord): Reduced {
  return {
    month: record.date.slice(0, 7),
    dayType: dayType(record.weekday),
    dayPart: dayPart(record.hour),
    category: record.category,
    length: lengthOf(record.duration),
    measured: record.measured,
  };
}

/** What a crowd record leaves out, beyond what the contribution record already does. */
export const CROWD_OMITTED = [
  'the day of the month and the day of the week',
  'the hour',
  'every level, in any form',
  'the octave bands and the bass indicator',
  'the browser, the platform and what it reported about processing',
  'whether the input clipped',
];

/* The calendar. Months open and close on Vancouver time, whatever zone the reader is in. */

const VANCOUVER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Vancouver',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** YYYY-MM-DD in Vancouver for an instant. */
export function vancouverDay(at: Date): string {
  const parts = VANCOUVER.formatToParts(at);
  const get = (type: string): string => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function previousMonth(month: string): string {
  const year = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  return m === 1 ? `${year - 1}-12` : `${year}-${String(m - 1).padStart(2, '0')}`;
}

export function daysInMonth(month: string): number {
  return new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
}

/** A month stays open for late entries until the end of this day of the next month. */
export const CLOSE_DAY = 7;

/** The months a record may be sent for: this one, and the last one until it closes. */
export function openMonths(now: Date): string[] {
  const day = vancouverDay(now);
  const month = day.slice(0, 7);
  return Number(day.slice(8, 10)) <= CLOSE_DAY ? [month, previousMonth(month)] : [month];
}

/** True once a month has closed: nothing more can be added to it and it may be published. */
export function isClosed(month: string, now: Date): boolean {
  return month < vancouverDay(now).slice(0, 7) && !openMonths(now).includes(month);
}

/** Days after a month ends before the backend deletes its records. */
export const RETENTION_DAYS = 90;

/** The first Vancouver day on which a month's records are no longer held. */
export function expiryDay(month: string): string {
  const last = Date.UTC(
    Number(month.slice(0, 4)),
    Number(month.slice(5, 7)) - 1,
    daysInMonth(month),
  );
  return new Date(last + (RETENTION_DAYS + 1) * 86_400_000).toISOString().slice(0, 10);
}
