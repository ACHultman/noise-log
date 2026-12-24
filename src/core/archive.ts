import { csv } from './csv.ts';
import {
  ARCHIVE_FORMAT,
  type Archive,
  ArchiveError,
  type Baseline,
  CATEGORY_LABEL,
  type Calibration,
  EFFECT_LABEL,
  type Incident,
  parseArchive,
} from './model.ts';
import { describeLevel } from './relative.ts';
import type { Jurisdiction } from './rules/types.ts';
import { classify } from './summary.ts';
import { hhmmss, isoDate, localParts, offsetLabel } from './time.ts';
import { type ZipEntry, unzip, zip } from './zip.ts';

export const ARCHIVE_JSON = 'noise-log.json';

const EXTENSIONS: Record<string, string> = {
  'audio/mp4': 'm4a',
  'audio/aac': 'aac',
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav',
  'audio/mpeg': 'mp3',
};

/** The file name a clip has inside an archive and in a report. Stable for a given incident. */
export function clipFileName(incident: Incident): string | null {
  if (incident.clip === null) return null;
  const p = localParts(Date.parse(incident.startUtc), incident.utcOffsetMinutes);
  const ext = EXTENSIONS[incident.clip.mime.split(';')[0]?.trim().toLowerCase() ?? ''] ?? 'bin';
  const time = hhmmss(p).replace(/:/g, '');
  return `clips/${isoDate(p)}_${time}_${incident.clip.id.slice(0, 8)}.${ext}`;
}

export async function sha256Hex(data: Uint8Array | ArrayBuffer): Promise<string> {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const digest = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

const yesNo = (v: boolean | null): string => (v === null ? 'not reported' : v ? 'on' : 'off');

export const CSV_COLUMNS = [
  'id',
  'kind',
  'date_local',
  'start_local',
  'end_local',
  'utc_offset',
  'time_zone',
  'start_utc',
  'end_utc',
  'duration_seconds',
  'times_estimated',
  'day_kind',
  'started_in_night_hours',
  'category',
  'place',
  'windows',
  'source_as_described',
  'effects',
  'loudness_1_to_5',
  'note',
  'compared_with',
  'average_above_db',
  'maximum_above_db',
  'c_minus_a_db',
  'low_frequency',
  'caveats',
  'estimated_dba',
  'estimated_dba_plus_minus',
  'leq_a_dbfs',
  'leq_c_dbfs',
  'leq_z_dbfs',
  'laf_max_dbfs',
  'l10_dbfs',
  'l50_dbfs',
  'l90_dbfs',
  'clipped_samples',
  'measured_seconds',
  'auto_gain_control',
  'noise_suppression',
  'echo_cancellation',
  'sample_rate_hz',
  'browser',
  'clip_file',
  'clip_seconds',
  'clip_sha256',
  'clock_minus_server_ms',
  'entered_utc',
  'edited_utc',
] as const;

/** One row per incident, oldest first. Levels are relative; the header names say so. */
export function incidentsCsv(
  incidents: readonly Incident[],
  baselines: readonly Baseline[],
  calibration: Calibration | null,
  jurisdiction: Jurisdiction,
): string {
  const rows: (string | number | null)[][] = [[...CSV_COLUMNS]];
  for (const i of [...incidents].sort((a, b) => a.startUtc.localeCompare(b.startUtc))) {
    const start = localParts(Date.parse(i.startUtc), i.utcOffsetMinutes);
    const end = localParts(Date.parse(i.endUtc), i.utcOffsetMinutes);
    const c = classify(i, jurisdiction);
    const d = describeLevel(i, baselines, calibration);
    rows.push([
      i.id,
      i.kind,
      isoDate(start),
      hhmmss(start),
      hhmmss(end),
      offsetLabel(i.utcOffsetMinutes),
      i.timeZone,
      i.startUtc,
      i.endUtc,
      Math.round(i.durationSeconds),
      i.timesEstimated ? 'yes' : 'no',
      c.dayKind,
      c.startedInQuietHours ? 'yes' : 'no',
      CATEGORY_LABEL[i.category],
      i.place,
      i.windows,
      i.sourceDescription,
      i.effects.map((e) => EFFECT_LABEL[e]).join('; '),
      i.loudness,
      i.note,
      d === null
        ? ''
        : d.basis === 'baseline'
          ? 'quiet baseline'
          : d.basis === 'own-background'
            ? 'own L90'
            : '',
      d?.aboveDb ?? null,
      d?.maxAboveDb ?? null,
      d?.cMinusA ?? null,
      d === null ? '' : d.lowFrequency ? 'yes' : 'no',
      d?.caveats.join(' ') ?? '',
      d?.absolute?.dbA ?? null,
      d?.absolute?.uncertaintyDb ?? null,
      i.level?.leqA ?? null,
      i.level?.leqC ?? null,
      i.level?.leqZ ?? null,
      i.level?.lafMax ?? null,
      i.level?.l10 ?? null,
      i.level?.l50 ?? null,
      i.level?.l90 ?? null,
      i.level?.clippedSamples ?? null,
      i.level?.seconds ?? null,
      i.capture === null ? '' : yesNo(i.capture.autoGainControl),
      i.capture === null ? '' : yesNo(i.capture.noiseSuppression),
      i.capture === null ? '' : yesNo(i.capture.echoCancellation),
      i.capture?.sampleRate ?? null,
      i.capture?.browser ?? '',
      clipFileName(i) ?? '',
      i.clip?.seconds ?? null,
      i.clip?.sha256 ?? '',
      i.clockCheck?.skewMs ?? null,
      i.createdUtc,
      i.editedUtc ?? '',
    ]);
  }
  return csv(rows);
}

export interface ClipFile {
  id: string;
  mime: string;
  data: Uint8Array;
}

const README = `This is a backup made by noise-log.

noise-log.json   Everything in the log, in the app's own format. Import this
                 file, or this whole ZIP, to restore the log on another device.
incidents.csv    The incidents as a table, for a spreadsheet.
clips/           Audio clips that were kept, one file per incident that has one.
                 Each clip's SHA-256 is recorded in noise-log.json and in the
                 CSV, so a file can be shown to be the one that was logged.

Levels in these files are relative to the phone's own digital full scale or to
a quiet recording made on the same phone. They are not sound pressure levels.
`;

/** Pack a log and its clips into one ZIP. */
export function packArchive(
  archive: Archive,
  clips: readonly ClipFile[],
  jurisdiction: Jurisdiction,
  now = new Date(),
): Uint8Array {
  const encoder = new TextEncoder();
  const byId = new Map(clips.map((c) => [c.id, c]));
  const entries: ZipEntry[] = [
    { name: 'README.txt', data: encoder.encode(README) },
    { name: ARCHIVE_JSON, data: encoder.encode(JSON.stringify(archive, null, 1)) },
    {
      name: 'incidents.csv',
      // A byte-order mark, so a spreadsheet reads the accents in a note correctly.
      data: encoder.encode(
        '\uFEFF' +
          incidentsCsv(archive.incidents, archive.baselines, archive.calibration, jurisdiction),
      ),
    },
  ];
  for (const incident of archive.incidents) {
    const name = clipFileName(incident);
    if (name === null || incident.clip === null) continue;
    const clip = byId.get(incident.clip.id);
    if (clip === undefined) {
      throw new ArchiveError(
        `The clip for the incident at ${incident.startUtc} is missing from storage.`,
      );
    }
    entries.push({ name, data: clip.data });
  }
  return zip(entries, now);
}

export interface Unpacked {
  archive: Archive;
  clips: ClipFile[];
}

/**
 * Read a backup: the ZIP this app writes, or a bare noise-log.json. Every
 * clip is checked against the SHA-256 recorded for it. An incident whose clip
 * file is absent comes back without a clip and is named in `missingClips`.
 */
export async function unpackArchive(
  bytes: Uint8Array,
): Promise<Unpacked & { missingClips: string[] }> {
  let json: Uint8Array = bytes;
  let files = new Map<string, Uint8Array>();
  const isZip = bytes.length > 3 && bytes[0] === 0x50 && bytes[1] === 0x4b;
  if (isZip) {
    files = new Map(unzip(bytes).map((e) => [e.name, e.data]));
    const entry = files.get(ARCHIVE_JSON);
    if (entry === undefined)
      throw new ArchiveError(
        `This ZIP has no ${ARCHIVE_JSON} in it, so it is not a noise-log backup.`,
      );
    json = entry;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(json));
  } catch {
    throw new ArchiveError('This file is not a noise-log backup: it is neither a ZIP nor JSON.');
  }
  const archive = parseArchive(parsed);
  const clips: ClipFile[] = [];
  const missingClips: string[] = [];
  for (const incident of archive.incidents) {
    const name = clipFileName(incident);
    if (name === null || incident.clip === null) continue;
    const data = files.get(name);
    if (data === undefined) {
      missingClips.push(name);
      incident.clip = null;
      continue;
    }
    if ((await sha256Hex(data)) !== incident.clip.sha256) {
      throw new ArchiveError(
        `${name} does not match the checksum recorded for it. The file was changed after it was logged.`,
      );
    }
    clips.push({ id: incident.clip.id, mime: incident.clip.mime, data });
  }
  return { archive, clips, missingClips };
}

export function newArchive(
  parts: Pick<Archive, 'profile' | 'incidents' | 'baselines' | 'calibration'>,
  appVersion: string,
  now = new Date(),
): Archive {
  return {
    format: ARCHIVE_FORMAT,
    schemaVersion: 1,
    exportedUtc: now.toISOString(),
    app: { name: 'noise-log', version: appVersion },
    ...parts,
    incidents: [...parts.incidents].sort((a, b) => a.startUtc.localeCompare(b.startUtc)),
  };
}
