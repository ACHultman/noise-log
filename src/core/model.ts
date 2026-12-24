import type { LevelSummary } from './dsp/meter.ts';

/** Version of the stored and exported shape. Bump it when a field changes meaning. */
export const SCHEMA_VERSION = 1;
export const ARCHIVE_FORMAT = 'noise-log';

export const CATEGORIES = [
  'construction',
  'music',
  'voices',
  'impact',
  'machinery',
  'vehicles',
  'animals',
  'alarm',
  'other',
] as const;
export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_LABEL: Record<Category, string> = {
  construction: 'Construction',
  music: 'Music or bass',
  voices: 'Voices or a gathering',
  impact: 'Footsteps or impacts',
  machinery: 'Machinery or ventilation',
  vehicles: 'Vehicles',
  animals: 'Animals',
  alarm: 'Alarm',
  other: 'Other',
};

export const WINDOWS = ['closed', 'open', 'unknown'] as const;
export type Windows = (typeof WINDOWS)[number];

export const EFFECTS = ['woke', 'no-sleep', 'no-work', 'no-conversation', 'left-room'] as const;
export type Effect = (typeof EFFECTS)[number];

export const EFFECT_LABEL: Record<Effect, string> = {
  woke: 'Woke me',
  'no-sleep': 'Could not get to sleep',
  'no-work': 'Could not work or study',
  'no-conversation': 'Could not hear speech or TV',
  'left-room': 'Left the room',
};

/** What the browser said it did to the microphone signal. null means it did not say. */
export interface CaptureInfo {
  sampleRate: number;
  autoGainControl: boolean | null;
  noiseSuppression: boolean | null;
  echoCancellation: boolean | null;
  /** Newer constraint; null where the browser does not report it. */
  voiceIsolation: boolean | null;
  channelCount: number | null;
  /** The input device's label as the browser gives it. Often empty. */
  deviceLabel: string;
  /** Browser family and platform, parsed from the user agent at capture time. */
  browser: string;
}

/** How the device clock compared with the web server's Date header, if it was checked. */
export interface ClockCheck {
  /** Device time minus server time, milliseconds. The header has one-second resolution. */
  skewMs: number;
  atUtc: string;
}

export interface ClipInfo {
  /** Key of the audio blob in the clips store and base name of the file in an archive. */
  id: string;
  mime: string;
  bytes: number;
  seconds: number;
  /** SHA-256 of the file, hex. Lets a listed clip be matched to a file later. */
  sha256: string;
  /** Seconds into the incident at which the clip starts. */
  offsetSeconds: number;
}

export interface Incident {
  id: string;
  /** measured: the microphone was on. manual: typed in afterwards. */
  kind: 'measured' | 'manual';
  /** ISO 8601 UTC. */
  startUtc: string;
  endUtc: string;
  /** IANA zone of the device when the entry was made, e.g. America/Vancouver. */
  timeZone: string;
  /** Minutes east of UTC at the start. Local time is UTC plus this. */
  utcOffsetMinutes: number;
  durationSeconds: number;
  /** For manual entries: the times are the user's estimate. */
  timesEstimated: boolean;
  clockCheck: ClockCheck | null;
  category: Category;
  /** Where in the home the phone was. Free text, short. */
  place: string;
  windows: Windows;
  /** Where the sound seemed to come from, in the user's words. */
  sourceDescription: string;
  effects: Effect[];
  /** How loud it seemed to the person, 1 (just audible) to 5 (very loud). Null if not given. */
  loudness: number | null;
  note: string;
  level: LevelSummary | null;
  capture: CaptureInfo | null;
  /** Wall-clock seconds between start and stop. Compared with level.seconds to spot gaps. */
  wallSeconds: number | null;
  clip: ClipInfo | null;
  createdUtc: string;
  editedUtc: string | null;
}

/** A recording of the room when it is quiet. Incidents are described relative to one of these. */
export interface Baseline {
  id: string;
  startUtc: string;
  timeZone: string;
  utcOffsetMinutes: number;
  place: string;
  windows: Windows;
  level: LevelSummary;
  capture: CaptureInfo;
}

/** One reading taken beside a sound level meter the user owns. */
export interface Calibration {
  id: string;
  atUtc: string;
  /** What the reference meter showed, dB(A). */
  referenceDbA: number;
  /** What this app measured at the same moment, LAeq in dBFS. */
  measuredLeqA: number;
  /** The reference meter's stated tolerance, plus or minus dB. */
  referenceToleranceDb: number;
  /** What the reference was, in the user's words. */
  referenceDescription: string;
  capture: CaptureInfo;
}

export interface Profile {
  /** Optional. Shown at the top of a report. Never leaves the device except in an export. */
  name: string;
  address: string;
  jurisdiction: string;
}

export interface Archive {
  format: typeof ARCHIVE_FORMAT;
  schemaVersion: number;
  exportedUtc: string;
  app: { name: string; version: string };
  profile: Profile;
  incidents: Incident[];
  baselines: Baseline[];
  calibration: Calibration | null;
}

export class ArchiveError extends Error {
  override name = 'ArchiveError';
}

// ---- validation ------------------------------------------------------------
// An archive comes back in from a file, which may be old, edited by hand or
// not ours at all. Everything is checked before anything is stored.

type Rec = Record<string, unknown>;

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const ID = /^[A-Za-z0-9_-]{1,64}$/;

function fail(path: string, expected: string): never {
  throw new ArchiveError(`${path}: expected ${expected}`);
}

function rec(v: unknown, path: string): Rec {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) fail(path, 'an object');
  return v as Rec;
}

function str(v: unknown, path: string, max = 2000): string {
  if (typeof v !== 'string') fail(path, 'text');
  if (v.length > max) fail(path, `at most ${max} characters`);
  return v;
}

function num(v: unknown, path: string, min = -Infinity, max = Infinity): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) fail(path, 'a number');
  if (v < min || v > max) fail(path, `a number from ${min} to ${max}`);
  return v;
}

function numOrNull(v: unknown, path: string, min?: number, max?: number): number | null {
  return v === null ? null : num(v, path, min, max);
}

function boolOrNull(v: unknown, path: string): boolean | null {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'boolean') fail(path, 'true, false or null');
  return v;
}

function iso(v: unknown, path: string): string {
  const s = str(v, path, 30);
  if (!ISO.test(s) || Number.isNaN(Date.parse(s)))
    fail(path, 'a UTC timestamp like 2026-03-01T06:02:11Z');
  return s;
}

function id(v: unknown, path: string): string {
  const s = str(v, path, 64);
  if (!ID.test(s)) fail(path, 'an id of letters, digits, - and _');
  return s;
}

function oneOf<T extends string>(v: unknown, options: readonly T[], path: string): T {
  if (typeof v !== 'string' || !options.includes(v as T))
    fail(path, `one of ${options.join(', ')}`);
  return v as T;
}

function list<T>(v: unknown, path: string, max: number, each: (x: unknown, p: string) => T): T[] {
  if (!Array.isArray(v)) fail(path, 'a list');
  if (v.length > max) fail(path, `at most ${max} entries`);
  return v.map((x, i) => each(x, `${path}[${i}]`));
}

const DB_MIN = -200;
const DB_MAX = 20;

function parseLevel(v: unknown, path: string): LevelSummary {
  const o = rec(v, path);
  const trace = rec(o['trace'], `${path}.trace`);
  const dbList = (x: unknown, p: string): number[] =>
    list(x, p, 6 * 3600, (y, q) => num(y, q, DB_MIN, DB_MAX));
  return {
    sampleRate: num(o['sampleRate'], `${path}.sampleRate`, 8000, 384_000),
    seconds: num(o['seconds'], `${path}.seconds`, 0, 7 * 86_400),
    leqA: num(o['leqA'], `${path}.leqA`, DB_MIN, DB_MAX),
    leqC: num(o['leqC'], `${path}.leqC`, DB_MIN, DB_MAX),
    leqZ: num(o['leqZ'], `${path}.leqZ`, DB_MIN, DB_MAX),
    lafMax: num(o['lafMax'], `${path}.lafMax`, DB_MIN, DB_MAX),
    l10: numOrNull(o['l10'], `${path}.l10`, DB_MIN, DB_MAX),
    l50: numOrNull(o['l50'], `${path}.l50`, DB_MIN, DB_MAX),
    l90: numOrNull(o['l90'], `${path}.l90`, DB_MIN, DB_MAX),
    peak: num(o['peak'], `${path}.peak`, DB_MIN, DB_MAX),
    clippedSamples: num(o['clippedSamples'], `${path}.clippedSamples`, 0),
    bands: list(o['bands'], `${path}.bands`, 40, (b, p) => {
      const band = rec(b, p);
      return {
        hz: num(band['hz'], `${p}.hz`, 1, 100_000),
        leq: num(band['leq'], `${p}.leq`, DB_MIN, DB_MAX),
      };
    }),
    trace: { a: dbList(trace['a'], `${path}.trace.a`), c: dbList(trace['c'], `${path}.trace.c`) },
  };
}

function parseCapture(v: unknown, path: string): CaptureInfo {
  const o = rec(v, path);
  return {
    sampleRate: num(o['sampleRate'], `${path}.sampleRate`, 8000, 384_000),
    autoGainControl: boolOrNull(o['autoGainControl'], `${path}.autoGainControl`),
    noiseSuppression: boolOrNull(o['noiseSuppression'], `${path}.noiseSuppression`),
    echoCancellation: boolOrNull(o['echoCancellation'], `${path}.echoCancellation`),
    voiceIsolation: boolOrNull(o['voiceIsolation'], `${path}.voiceIsolation`),
    channelCount: numOrNull(o['channelCount'] ?? null, `${path}.channelCount`, 1, 64),
    deviceLabel: str(o['deviceLabel'], `${path}.deviceLabel`, 200),
    browser: str(o['browser'], `${path}.browser`, 200),
  };
}

function parseClip(v: unknown, path: string): ClipInfo {
  const o = rec(v, path);
  const sha = str(o['sha256'], `${path}.sha256`, 64);
  if (!/^[0-9a-f]{64}$/.test(sha)) fail(`${path}.sha256`, '64 hex digits');
  const mime = str(o['mime'], `${path}.mime`, 100);
  if (!/^audio\/[a-z0-9.+-]+(;.*)?$/i.test(mime)) fail(`${path}.mime`, 'an audio type');
  return {
    id: id(o['id'], `${path}.id`),
    mime,
    bytes: num(o['bytes'], `${path}.bytes`, 0, 50_000_000),
    seconds: num(o['seconds'], `${path}.seconds`, 0, 600),
    sha256: sha,
    offsetSeconds: num(o['offsetSeconds'], `${path}.offsetSeconds`, 0),
  };
}

export function parseIncident(v: unknown, path = 'incident'): Incident {
  const o = rec(v, path);
  const startUtc = iso(o['startUtc'], `${path}.startUtc`);
  const endUtc = iso(o['endUtc'], `${path}.endUtc`);
  if (Date.parse(endUtc) < Date.parse(startUtc))
    fail(`${path}.endUtc`, 'a time at or after startUtc');
  const check = o['clockCheck'];
  return {
    id: id(o['id'], `${path}.id`),
    kind: oneOf(o['kind'], ['measured', 'manual'] as const, `${path}.kind`),
    startUtc,
    endUtc,
    timeZone: str(o['timeZone'], `${path}.timeZone`, 64),
    utcOffsetMinutes: num(o['utcOffsetMinutes'], `${path}.utcOffsetMinutes`, -900, 900),
    durationSeconds: num(o['durationSeconds'], `${path}.durationSeconds`, 0, 7 * 86_400),
    timesEstimated: o['timesEstimated'] === true,
    clockCheck:
      check === null || check === undefined
        ? null
        : {
            skewMs: num(rec(check, `${path}.clockCheck`)['skewMs'], `${path}.clockCheck.skewMs`),
            atUtc: iso(rec(check, `${path}.clockCheck`)['atUtc'], `${path}.clockCheck.atUtc`),
          },
    category: oneOf(o['category'], CATEGORIES, `${path}.category`),
    place: str(o['place'], `${path}.place`, 80),
    windows: oneOf(o['windows'], WINDOWS, `${path}.windows`),
    sourceDescription: str(o['sourceDescription'], `${path}.sourceDescription`, 200),
    effects: [
      ...new Set(list(o['effects'], `${path}.effects`, 10, (e, p) => oneOf(e, EFFECTS, p))),
    ],
    loudness:
      o['loudness'] === null || o['loudness'] === undefined
        ? null
        : Math.round(num(o['loudness'], `${path}.loudness`, 1, 5)),
    note: str(o['note'], `${path}.note`, 2000),
    level: o['level'] === null ? null : parseLevel(o['level'], `${path}.level`),
    capture: o['capture'] === null ? null : parseCapture(o['capture'], `${path}.capture`),
    wallSeconds: numOrNull(o['wallSeconds'] ?? null, `${path}.wallSeconds`, 0),
    clip:
      o['clip'] === null || o['clip'] === undefined ? null : parseClip(o['clip'], `${path}.clip`),
    createdUtc: iso(o['createdUtc'], `${path}.createdUtc`),
    editedUtc:
      o['editedUtc'] === null || o['editedUtc'] === undefined
        ? null
        : iso(o['editedUtc'], `${path}.editedUtc`),
  };
}

function parseBaseline(v: unknown, path: string): Baseline {
  const o = rec(v, path);
  return {
    id: id(o['id'], `${path}.id`),
    startUtc: iso(o['startUtc'], `${path}.startUtc`),
    timeZone: str(o['timeZone'], `${path}.timeZone`, 64),
    utcOffsetMinutes: num(o['utcOffsetMinutes'], `${path}.utcOffsetMinutes`, -900, 900),
    place: str(o['place'], `${path}.place`, 80),
    windows: oneOf(o['windows'], WINDOWS, `${path}.windows`),
    level: parseLevel(o['level'], `${path}.level`),
    capture: parseCapture(o['capture'], `${path}.capture`),
  };
}

function parseCalibration(v: unknown, path: string): Calibration {
  const o = rec(v, path);
  return {
    id: id(o['id'], `${path}.id`),
    atUtc: iso(o['atUtc'], `${path}.atUtc`),
    referenceDbA: num(o['referenceDbA'], `${path}.referenceDbA`, 20, 130),
    measuredLeqA: num(o['measuredLeqA'], `${path}.measuredLeqA`, DB_MIN, DB_MAX),
    referenceToleranceDb: num(o['referenceToleranceDb'], `${path}.referenceToleranceDb`, 0, 10),
    referenceDescription: str(o['referenceDescription'], `${path}.referenceDescription`, 200),
    capture: parseCapture(o['capture'], `${path}.capture`),
  };
}

export const MAX_INCIDENTS = 20_000;

/** Check a parsed JSON value and return it as an Archive, or throw ArchiveError saying where it is wrong. */
export function parseArchive(v: unknown): Archive {
  const o = rec(v, 'archive');
  if (o['format'] !== ARCHIVE_FORMAT) {
    throw new ArchiveError(
      'This is not a noise-log export: the "format" field is missing or different.',
    );
  }
  const version = num(o['schemaVersion'], 'archive.schemaVersion', 1);
  if (version > SCHEMA_VERSION) {
    throw new ArchiveError(
      `This export is schema version ${version}. This copy of the app reads up to version ${SCHEMA_VERSION}. Update the app and try again.`,
    );
  }
  const app = rec(o['app'], 'archive.app');
  const profile = rec(o['profile'], 'archive.profile');
  const incidents = list(o['incidents'], 'archive.incidents', MAX_INCIDENTS, parseIncident);
  const seen = new Set<string>();
  for (const incident of incidents) {
    if (seen.has(incident.id))
      throw new ArchiveError(`archive.incidents: the id ${incident.id} appears twice`);
    seen.add(incident.id);
  }
  return {
    format: ARCHIVE_FORMAT,
    schemaVersion: version,
    exportedUtc: iso(o['exportedUtc'], 'archive.exportedUtc'),
    app: {
      name: str(app['name'], 'archive.app.name', 64),
      version: str(app['version'], 'archive.app.version', 32),
    },
    profile: {
      name: str(profile['name'], 'archive.profile.name', 120),
      address: str(profile['address'], 'archive.profile.address', 240),
      jurisdiction: str(profile['jurisdiction'], 'archive.profile.jurisdiction', 64),
    },
    incidents,
    baselines: list(o['baselines'], 'archive.baselines', 500, parseBaseline),
    calibration:
      o['calibration'] === null || o['calibration'] === undefined
        ? null
        : parseCalibration(o['calibration'], 'archive.calibration'),
  };
}
