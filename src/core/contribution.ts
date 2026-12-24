import type { Baseline, Calibration, Category, Incident } from './model.ts';
import { describeLevel, processing } from './relative.ts';
import { isoDate, localParts } from './time.ts';

/**
 * The contribution record: what one incident would be reduced to if its
 * owner ever chose to add it to a shared map.
 *
 * Nothing in this app sends these anywhere. The format exists so that it can
 * be read, argued with and tested by hand before anything is built on it.
 * docs/crowd-map.md says what would have to be true first.
 *
 * What is left out is the point: no audio, no free text, no address, no
 * coordinates, no exact times, no ids that link a record to the log it came
 * from, and no device or microphone name.
 */
export const CONTRIBUTION_FORMAT = 'noise-log-contribution';
export const CONTRIBUTION_VERSION = 1;

/** Durations are rounded into these, so that a record cannot be matched to a log by its exact length. */
export const DURATION_BUCKETS = [
  ['under-1-min', 60],
  ['1-to-5-min', 300],
  ['5-to-15-min', 900],
  ['15-to-60-min', 3600],
  ['1-to-4-h', 14_400],
  ['over-4-h', Infinity],
] as const;
export type DurationBucket = (typeof DURATION_BUCKETS)[number][0];

export function durationBucket(seconds: number): DurationBucket {
  for (const [name, limit] of DURATION_BUCKETS) if (seconds < limit) return name;
  return 'over-4-h';
}

/** A coarse place. Never an address or a coordinate. */
export interface Area {
  /** Which list of areas the id comes from. */
  scheme: 'vancouver-local-area';
  id: string;
}

/** The City of Vancouver's 22 local planning areas, as the City names them. */
export const VANCOUVER_LOCAL_AREAS = [
  'Arbutus Ridge',
  'Downtown',
  'Dunbar-Southlands',
  'Fairview',
  'Grandview-Woodland',
  'Hastings-Sunrise',
  'Kensington-Cedar Cottage',
  'Kerrisdale',
  'Killarney',
  'Kitsilano',
  'Marpole',
  'Mount Pleasant',
  'Oakridge',
  'Renfrew-Collingwood',
  'Riley Park',
  'Shaughnessy',
  'South Cambie',
  'Strathcona',
  'Sunset',
  'Victoria-Fraserview',
  'West End',
  'West Point Grey',
] as const;

export interface ContributionRecord {
  /** Local calendar date, YYYY-MM-DD. */
  date: string;
  /** Local hour the incident began, 0 to 23. Minutes are dropped. */
  hour: number;
  /** 0 Sunday to 6 Saturday. */
  weekday: number;
  area: Area | null;
  category: Category;
  duration: DurationBucket;
  measured: boolean;
  /** What the level is relative to. "none" for manual entries. */
  basis: 'baseline' | 'own-background' | 'none';
  /** LAeq above the basis, whole dB. Null when not measured. */
  aboveDb: number | null;
  /** LAFmax above the basis, whole dB. */
  maxAboveDb: number | null;
  /** LCeq minus LAeq, whole dB: the low-frequency indicator. */
  cMinusA: number | null;
  /**
   * Octave bands, each as whole dB relative to the 1 kHz band of the same
   * recording. A spectrum shape, which survives an unknown microphone gain.
   */
  bands: { hz: number; reOneKilohertzDb: number }[];
  /** "Chrome on Android": browser family and platform, without versions. */
  deviceClass: string | null;
  /** off: the browser reported all processing off. on: reported some on. unknown: did not say. */
  processing: 'off' | 'on' | 'unknown' | null;
  clipped: boolean | null;
}

export interface ContributionSet {
  format: typeof CONTRIBUTION_FORMAT;
  version: number;
  /** Rules the records were made under, so a reader need not guess. */
  omits: string[];
  records: ContributionRecord[];
}

export const OMITTED = [
  'audio',
  'notes and every other free-text field',
  'name and address',
  'coordinates',
  'minutes and seconds of the start time',
  'exact duration',
  'entry ids',
  'device and microphone names, browser versions',
  'absolute levels',
];

export function toContribution(
  incident: Incident,
  baselines: readonly Baseline[],
  calibration: Calibration | null,
  area: Area | null,
): ContributionRecord {
  const p = localParts(Date.parse(incident.startUtc), incident.utcOffsetMinutes);
  // The calibration is passed so the same description is used as elsewhere; its absolute estimate is not copied.
  const level = describeLevel(incident, baselines, calibration);
  const oneK = incident.level?.bands.find((b) => b.hz === 1000)?.leq ?? null;
  return {
    date: isoDate(p),
    hour: p.hour,
    weekday: p.weekday,
    area,
    category: incident.category,
    duration: durationBucket(incident.durationSeconds),
    measured: incident.kind === 'measured' && level !== null,
    basis: level?.basis ?? 'none',
    aboveDb: level?.aboveDb ?? null,
    maxAboveDb: level?.maxAboveDb ?? null,
    cMinusA: level?.cMinusA ?? null,
    bands:
      incident.level === null || oneK === null
        ? []
        : incident.level.bands.map((b) => ({
            hz: b.hz,
            reOneKilohertzDb: Math.round(b.leq - oneK),
          })),
    deviceClass: incident.capture === null ? null : incident.capture.browser.replace(/\s\d+/g, ''),
    processing: incident.capture === null ? null : processing(incident.capture).overall,
    clipped: incident.level === null ? null : incident.level.clippedSamples > 0,
  };
}

export function contributionSet(
  incidents: readonly Incident[],
  baselines: readonly Baseline[],
  calibration: Calibration | null,
  area: Area | null,
): ContributionSet {
  const records = incidents.map((i) => toContribution(i, baselines, calibration, area));
  // Sorted by content, not by the order of the log, so position says nothing.
  records.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  return { format: CONTRIBUTION_FORMAT, version: CONTRIBUTION_VERSION, omits: OMITTED, records };
}

export function parseArea(value: string): Area | null {
  return (VANCOUVER_LOCAL_AREAS as readonly string[]).includes(value)
    ? { scheme: 'vancouver-local-area', id: value }
    : null;
}
