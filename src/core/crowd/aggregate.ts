import { CATEGORIES, type Category } from '../model.ts';
import {
  DAY_PARTS,
  DAY_TYPES,
  LENGTHS,
  type AreaName,
  type DayPart,
  type DayType,
  type Length,
} from './record.ts';

/**
 * From stored rows to the figures that may be shown.
 *
 * One implementation, used by the backend's aggregation job, by the
 * simulation in sim/ that chose its constants, and by the tests. The rules:
 *
 *   - Every figure is about contributors, not records. A contributor who sent
 *     sixty records weighs the same as one who sent two.
 *   - An area and month is shown only with at least AREA_MIN contributors.
 *   - A figure inside it is shown only if at least K contributors have a
 *     record in it. "Fewer than K" and "none" look the same.
 *   - If exactly one figure in a breakdown is withheld, a second is withheld
 *     too, so the first cannot be worked out by subtraction.
 *   - Shares are rounded to 5 points and contributor counts to a range.
 */

/** The fewest contributors behind any published figure. */
export const K = 5;
/** The fewest contributors in an area and month before anything about it is published. */
export const AREA_MIN = 20;
/** The fraction of contributors dropped from each end by the trimmed estimator, which is not the one published. */
export const TRIM = 0.2;
/** Shares are rounded to this many percentage points. */
export const SHARE_STEP = 5;

export const CELLS_FORMAT = 'noise-log-crowd-cells';

export interface Row {
  /** Anything that is the same for one contributor's rows in one month and differs between contributors. */
  device: string;
  dayType: DayType;
  dayPart: DayPart;
  category: Category;
  length: Length;
  measured: boolean;
}

export const HOWS = ['measured', 'from-memory'] as const;
export type How = (typeof HOWS)[number];

/** A percentage rounded to SHARE_STEP, or null when fewer than K contributors are behind it. */
export type Share = number | null;

export interface AreaCell {
  /** A range, never a count: "20-49". */
  contributors: string;
  /** Records per week from the contributor in the middle, to the nearest half. */
  perContributorWeek: number;
  dayPart: Record<DayPart, Share>;
  dayType: Record<DayType, Share>;
  category: Record<Category, Share>;
  length: Record<Length, Share>;
  how: Record<How, Share>;
}

export interface CellsDocument {
  format: typeof CELLS_FORMAT;
  version: 1;
  /** True for the invented figures bundled with the app. Never true of anything a backend serves. */
  synthetic: boolean;
  k: number;
  areaMinimum: number;
  /** The areas contributions are accepted for. */
  pilotAreas: AreaName[];
  months: { month: string; areas: Partial<Record<AreaName, AreaCell>> }[];
}

export function contributorRange(n: number): string {
  const edges = [AREA_MIN, 50, 100, 200, 500, 1000];
  for (let i = edges.length - 1; i >= 0; i--) {
    const low = edges[i] as number;
    if (n >= low) {
      const next = edges[i + 1];
      return next === undefined ? `${low}+` : `${low}-${next - 1}`;
    }
  }
  return `under ${AREA_MIN}`;
}

export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[mid] as number)
    : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

/** The mean after dropping the lowest and highest `trim` fraction of values. */
export function trimmedMean(values: readonly number[], trim = TRIM): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const g = Math.floor(trim * sorted.length);
  const kept = sorted.slice(g, sorted.length - g);
  return kept.reduce((s, v) => s + v, 0) / kept.length;
}

export type ShareEstimator = 'pooled' | 'device-mean' | 'device-trimmed';

/**
 * The share of records falling under each key, three ways.
 *   pooled          records under the key over all records. One busy contributor dominates.
 *   device-mean     each contributor's own share, averaged. What is published: m contributors
 *                   acting together among n others move it by at most m/(n+m), whatever they send.
 *   device-trimmed  the same after trimming, then scaled to sum to one. Kept for comparison:
 *                   the simulation found it less accurate and no harder to move.
 * `counts` holds, per contributor, how many of their records fall under each key.
 */
export function shares<T extends string>(
  counts: readonly Record<T, number>[],
  keys: readonly T[],
  estimator: ShareEstimator,
): Record<T, number> {
  const out = Object.fromEntries(keys.map((k) => [k, 0])) as Record<T, number>;
  if (counts.length === 0) return out;
  if (estimator === 'pooled') {
    let total = 0;
    for (const c of counts)
      for (const k of keys) {
        out[k] += c[k];
        total += c[k];
      }
    if (total > 0) for (const k of keys) out[k] /= total;
    return out;
  }
  const own = counts
    .map((c) => {
      const total = keys.reduce((s, k) => s + c[k], 0);
      return total === 0 ? null : keys.map((k) => c[k] / total);
    })
    .filter((v) => v !== null);
  if (own.length === 0) return out;
  keys.forEach((k, i) => {
    const column = own.map((v) => v[i] as number);
    out[k] =
      estimator === 'device-mean'
        ? column.reduce((s, v) => s + v, 0) / column.length
        : trimmedMean(column);
  });
  const sum = keys.reduce((s, k) => s + out[k], 0);
  if (sum > 0) for (const k of keys) out[k] /= sum;
  else return shares(counts, keys, 'device-mean');
  return out;
}

/**
 * Withhold what too few contributors stand behind. `behind` is how many
 * contributors have a record under each key.
 */
export function suppress<T extends string>(
  estimate: Record<T, number>,
  behind: Record<T, number>,
  keys: readonly T[],
  k = K,
): Record<T, Share> {
  const shown = new Set(keys.filter((key) => behind[key] >= k));
  if (shown.size === keys.length - 1) {
    // One withheld figure is the rest subtracted from 100. Withhold the weakest of the rest as well.
    const weakest = [...shown].sort(
      (a, b) =>
        behind[a] - behind[b] || estimate[a] - estimate[b] || keys.indexOf(a) - keys.indexOf(b),
    )[0];
    if (weakest !== undefined) shown.delete(weakest);
  }
  return Object.fromEntries(
    keys.map((key) => [
      key,
      shown.has(key) ? Math.round((estimate[key] * 100) / SHARE_STEP) * SHARE_STEP : null,
    ]),
  ) as Record<T, Share>;
}

function breakdown<T extends string>(
  byDevice: readonly Row[][],
  keys: readonly T[],
  keyOf: (row: Row) => T,
): Record<T, Share> {
  const counts = byDevice.map((rows) => {
    const c = Object.fromEntries(keys.map((k) => [k, 0])) as Record<T, number>;
    for (const row of rows) c[keyOf(row)]++;
    return c;
  });
  const behind = Object.fromEntries(
    keys.map((k) => [k, counts.filter((c) => c[k] > 0).length]),
  ) as Record<T, number>;
  return suppress(shares(counts, keys, 'device-mean'), behind, keys);
}

/**
 * The published figures for one area in one month, or null when there are too
 * few contributors to publish anything.
 */
export function aggregateArea(rows: readonly Row[], daysInMonth: number): AreaCell | null {
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const list = groups.get(row.device);
    if (list === undefined) groups.set(row.device, [row]);
    else list.push(row);
  }
  if (groups.size < AREA_MIN) return null;
  const byDevice = [...groups.values()];
  const weeks = daysInMonth / 7;
  return {
    contributors: contributorRange(groups.size),
    perContributorWeek: Math.round(median(byDevice.map((r) => r.length / weeks)) * 2) / 2,
    dayPart: breakdown(byDevice, DAY_PARTS, (r) => r.dayPart),
    dayType: breakdown(byDevice, DAY_TYPES, (r) => r.dayType),
    category: breakdown(byDevice, CATEGORIES, (r) => r.category),
    length: breakdown(byDevice, LENGTHS, (r) => r.length),
    how: breakdown(byDevice, HOWS, (r) => (r.measured ? 'measured' : 'from-memory')),
  };
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function parseBreakdown<T extends string>(
  value: unknown,
  keys: readonly T[],
): Record<T, Share> | null {
  if (!isObject(value) || Object.keys(value).length !== keys.length) return null;
  const out = {} as Record<T, Share>;
  for (const key of keys) {
    const v = value[key];
    if (v === null) out[key] = null;
    else if (typeof v === 'number' && v >= 0 && v <= 100 && v % SHARE_STEP === 0) out[key] = v;
    else return null;
  }
  return out;
}

const AREA_CELL_KEYS = [
  'contributors',
  'perContributorWeek',
  'dayPart',
  'dayType',
  'category',
  'length',
  'how',
];

export function parseAreaCell(value: unknown): AreaCell | null {
  if (!isObject(value) || Object.keys(value).length !== AREA_CELL_KEYS.length) return null;
  const { contributors, perContributorWeek } = value;
  if (typeof contributors !== 'string' || !/^\d{2,4}(-\d{2,4}|\+)$/.test(contributors)) return null;
  if (
    typeof perContributorWeek !== 'number' ||
    perContributorWeek < 0 ||
    perContributorWeek > 100 ||
    (perContributorWeek * 2) % 1 !== 0
  )
    return null;
  const dayPart = parseBreakdown(value['dayPart'], DAY_PARTS);
  const dayType = parseBreakdown(value['dayType'], DAY_TYPES);
  const category = parseBreakdown(value['category'], CATEGORIES);
  const length = parseBreakdown(value['length'], LENGTHS);
  const how = parseBreakdown(value['how'], HOWS);
  if (dayPart === null || dayType === null || category === null || length === null || how === null)
    return null;
  return { contributors, perContributorWeek, dayPart, dayType, category, length, how };
}

/**
 * Read a cells document from anywhere, trusting nothing: the app shows only
 * what passes this, so a backend cannot make it display something else.
 */
export function parseCellsDocument(
  value: unknown,
  areaNames: readonly AreaName[],
): CellsDocument | null {
  if (!isObject(value)) return null;
  const keys = ['format', 'version', 'synthetic', 'k', 'areaMinimum', 'pilotAreas', 'months'];
  if (Object.keys(value).length !== keys.length || !keys.every((k) => Object.hasOwn(value, k)))
    return null;
  if (value['format'] !== CELLS_FORMAT || value['version'] !== 1) return null;
  if (typeof value['synthetic'] !== 'boolean') return null;
  if (value['k'] !== K || value['areaMinimum'] !== AREA_MIN) return null;
  const pilot = value['pilotAreas'];
  if (!Array.isArray(pilot) || !pilot.every((a) => (areaNames as readonly unknown[]).includes(a)))
    return null;
  const months = value['months'];
  if (!Array.isArray(months) || months.length > 120) return null;
  const outMonths: CellsDocument['months'] = [];
  for (const m of months as unknown[]) {
    if (!isObject(m) || Object.keys(m).length !== 2) return null;
    const month = m['month'];
    const areas = m['areas'];
    if (typeof month !== 'string' || !/^20\d\d-(0[1-9]|1[0-2])$/.test(month)) return null;
    if (!isObject(areas)) return null;
    const outAreas: Partial<Record<AreaName, AreaCell>> = {};
    for (const [name, cell] of Object.entries(areas)) {
      if (!(areaNames as readonly string[]).includes(name)) return null;
      const parsed = parseAreaCell(cell);
      if (parsed === null) return null;
      outAreas[name as AreaName] = parsed;
    }
    outMonths.push({ month, areas: outAreas });
  }
  return {
    format: CELLS_FORMAT,
    version: 1,
    synthetic: value['synthetic'],
    k: K,
    areaMinimum: AREA_MIN,
    pilotAreas: pilot as AreaName[],
    months: outMonths,
  };
}
