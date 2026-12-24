import { readFileSync } from 'node:fs';

import { Miniflare, convertV4MiniflareOptions } from 'miniflare';

import { VANCOUVER_LOCAL_AREAS } from '../../src/core/contribution.ts';
import { parseCellsDocument, type CellsDocument } from '../../src/core/crowd/aggregate.ts';
import { CATEGORIES } from '../../src/core/model.ts';
import { monthPseudonym, newRid, newSecret, toHex } from '../../src/core/crowd/pseudonym.ts';
import {
  CROWD_VERSION,
  DAY_PARTS,
  DAY_TYPES,
  LENGTHS,
  SUBMISSION_FORMAT,
  type AreaName,
  type CrowdRecord,
  type Submission,
} from '../../src/core/crowd/record.ts';
import { handle, type Env } from '../src/app.ts';

/**
 * A local D1: the SQLite that `wrangler dev` uses, in workerd, on this
 * machine, in memory. No Cloudflare account and no network are involved.
 *
 * Most tests call the backend's handle() directly with this database, so they
 * can choose the time. worker.test.ts runs the bundled Worker itself.
 */

export const ORIGIN = 'https://achultman.github.io';
export const MIGRATION: string = readFileSync(
  new URL('../migrations/0001_init.sql', import.meta.url).pathname,
  'utf8',
);

/** Split a migration into statements, keeping each trigger body whole. */
export function statements(sql: string): string[] {
  const out: string[] = [];
  let current = '';
  for (const line of sql.split('\n')) {
    if (line.trim().startsWith('--') || (current === '' && line.trim() === '')) continue;
    current += `${line}\n`;
    const trimmed = line.trim();
    const inTrigger = /^CREATE TRIGGER/i.test(current.trim());
    if (inTrigger ? /^END;$/i.test(trimmed) : trimmed.endsWith(';')) {
      out.push(current.trim());
      current = '';
    }
  }
  return out;
}

export interface Local {
  mf: Miniflare;
  db: D1Database;
  env: Env;
  close(): Promise<void>;
}

export const WORKER_OPTIONS = {
  modules: true,
  compatibilityDate: '2026-12-01',
  d1Databases: { DB: 'noise-log-crowd-test' },
} as const;

export async function local(vars: Partial<Omit<Env, 'DB'>> = {}): Promise<Local> {
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      ...WORKER_OPTIONS,
      script: 'export default { fetch() { return new Response("not the worker"); } };',
    }),
  );
  // Miniflare hands back a proxy to the D1 inside workerd, which is the point.
  // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
  const db: D1Database = await mf.getD1Database('DB');
  for (const statement of statements(MIGRATION)) await db.prepare(statement).run();
  return {
    mf,
    db,
    env: {
      DB: db,
      ACCEPTING: 'true',
      PILOT_AREAS: 'Mount Pleasant|Kitsilano',
      ALLOWED_ORIGIN: ORIGIN,
      ...vars,
    },
    close: () => mf.dispose(),
  };
}

/** Noon in Vancouver on a date, give or take daylight saving: safely inside the day. */
export const at = (day: string): Date => new Date(`${day}T20:00:00Z`);

let network = 0;
/** A fresh /24 each call, from the documentation ranges and beyond. */
export const freshIp = (): string => {
  network++;
  return `10.${(network >> 8) & 255}.${network & 255}.7`;
};

export interface PostOptions {
  ip?: string;
  origin?: string | null;
  contentType?: string | null;
  userAgent?: string;
  raw?: string | Uint8Array<ArrayBuffer>;
}

export function post(path: string, body: unknown, options: PostOptions = {}): Request {
  const headers = new Headers();
  if (options.contentType !== null)
    headers.set('content-type', options.contentType ?? 'application/json');
  if (options.origin !== null) headers.set('origin', options.origin ?? ORIGIN);
  headers.set('cf-connecting-ip', options.ip ?? freshIp());
  if (options.userAgent !== undefined) headers.set('user-agent', options.userAgent);
  return new Request(`https://crowd.invalid${path}`, {
    method: 'POST',
    headers,
    body: options.raw ?? JSON.stringify(body),
  });
}

export const get = (path: string): Request => new Request(`https://crowd.invalid${path}`);

export async function send(
  l: Local,
  request: Request,
  now: Date,
): Promise<{ status: number; body: Record<string, unknown>; response: Response }> {
  const response = await handle(request, l.env, now);
  const text = await response.clone().text();
  return {
    status: response.status,
    body: text === '' ? {} : (JSON.parse(text) as Record<string, unknown>),
    response,
  };
}

export function record(patch: Partial<CrowdRecord> = {}): CrowdRecord {
  return {
    rid: newRid(),
    dayType: 'weekday',
    dayPart: 'night',
    category: 'music',
    length: '5-to-60-min',
    measured: true,
    ...patch,
  };
}

/** A device: a secret that stays here, and the submissions it would make. */
export class Device {
  readonly secret = newSecret();
  readonly ip = freshIp();
  pseudonym(month: string): Promise<string> {
    return monthPseudonym(this.secret, month);
  }
  async submission(
    month: string,
    area: AreaName,
    records: CrowdRecord[] = [record()],
  ): Promise<Submission> {
    return {
      format: SUBMISSION_FORMAT,
      version: CROWD_VERSION,
      month,
      area,
      pseudonym: await this.pseudonym(month),
      records,
    };
  }
}

export async function rowCount(db: D1Database, table = 'contributions'): Promise<number> {
  const row = await db.prepare(`SELECT count(*) AS n FROM ${table}`).first<{ n: number }>();
  return row?.n ?? -1;
}

/** Every value in every table, as text, for tests that look for something that must not be there. */
export async function dump(db: D1Database): Promise<string> {
  let out = '';
  for (const table of ['contributions', 'counters', 'salts', 'published']) {
    const rows = await db.prepare(`SELECT * FROM ${table}`).all();
    for (const row of rows.results) {
      for (const value of Object.values(row)) {
        out += Array.isArray(value)
          ? `${toHex(new Uint8Array(value as number[]))} ${String.fromCharCode(...(value as number[]))}`
          : String(value);
        out += '\n';
      }
    }
  }
  return out;
}

/** A small seeded generator for the fuzz tests. */
export function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randomRecord(random: () => number): CrowdRecord {
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)] as T;
  return {
    rid: newRid(),
    dayType: pick(DAY_TYPES),
    dayPart: pick(DAY_PARTS),
    category: pick(CATEGORIES),
    length: pick(LENGTHS),
    measured: random() < 0.5,
  };
}

/**
 * Have `count` new devices each send the records `make` gives them, on one day.
 * Returns the devices, so a test can delete or add later.
 */
export async function crowd(
  l: Local,
  month: string,
  area: AreaName,
  count: number,
  now: Date,
  make: (index: number) => CrowdRecord[],
): Promise<Device[]> {
  const devices: Device[] = [];
  for (let i = 0; i < count; i++) {
    const device = new Device();
    const result = await send(
      l,
      post('/v1/contributions', await device.submission(month, area, make(i)), { ip: device.ip }),
      now,
    );
    if (result.status !== 200)
      throw new Error(`device ${i} was refused: ${JSON.stringify(result.body)}`);
    devices.push(device);
  }
  return devices;
}

/** One night record and three others: a quarter at night. */
export const quarterAtNight = (): CrowdRecord[] => [
  record({ dayPart: 'night', category: 'music' }),
  record({ dayPart: 'morning', category: 'construction' }),
  record({ dayPart: 'afternoon', category: 'construction' }),
  record({ dayPart: 'evening', category: 'voices' }),
];

export async function publishedCells(l: Local, now: Date): Promise<CellsDocument> {
  const result = await send(l, get('/v1/cells'), now);
  const document = parseCellsDocument(result.body, VANCOUVER_LOCAL_AREAS);
  if (document === null) throw new Error(`not a cells document: ${JSON.stringify(result.body)}`);
  return document;
}
