import { VANCOUVER_LOCAL_AREAS } from '../../src/core/contribution.ts';
import {
  AREA_MIN,
  CELLS_FORMAT,
  K,
  aggregateArea,
  type AreaCell,
  type CellsDocument,
  type Row,
} from '../../src/core/crowd/aggregate.ts';
import { hmacSha256, storedHash, toHex } from '../../src/core/crowd/pseudonym.ts';
import {
  LIMITS,
  daysInMonth,
  expiryDay,
  isClosed,
  openMonths,
  parseDeletion,
  parseSubmission,
  previousMonth,
  vancouverDay,
  type AreaName,
} from '../../src/core/crowd/record.ts';

/**
 * The whole backend: three public routes and one daily job.
 *
 *   POST /v1/contributions   store records, if every check passes
 *   POST /v1/delete          delete records by the handles only their sender has
 *   GET  /v1/cells           the published figures, and nothing else
 *   GET  /v1/status          whether collection is open, and for where
 *
 * There is no route that returns a stored record, a hash, a counter or a
 * count of anything. There is no logging: no console call, no log service,
 * and wrangler.jsonc switches the platform's own Worker logs off.
 *
 * The only thing read from a request besides its body is the CF-Connecting-IP
 * header, and it is cut to a network prefix and hashed with a salt that is
 * deleted within two days. `request.cf` (city, coordinates, network owner) is
 * never touched. test/privacy.test.ts holds this file to that.
 */

export interface Env {
  DB: D1Database;
  ACCEPTING: string;
  PILOT_AREAS: string;
  ALLOWED_ORIGIN: string;
}

export const POLICY = {
  /** Requests one network may make in a day, of any kind that writes. */
  networkRequestsPerDay: 60,
  /** New pseudonyms one network may introduce in a day. */
  networkNewPerDay: 5,
  /**
   * New pseudonyms one network may introduce in a calendar month. Without it one home connection
   * could invent the twenty contributors an area needs in four days. Its price is a second, longer
   * lived counter: see MONTH_SLOT.
   */
  networkNewPerMonth: 8,
  /** New pseudonyms the whole service accepts in a day. Past it, collection closes until tomorrow. */
  globalNewPerDay: 200,
} as const;

const json = (status: number, body: unknown, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      ...headers,
    },
  });

const refuse = (status: number, error: string, headers: Record<string, string> = {}): Response =>
  json(status, { error }, headers);

export function pilotAreas(env: Env): AreaName[] {
  const wanted = env.PILOT_AREAS.split('|').map((s) => s.trim());
  return VANCOUVER_LOCAL_AREAS.filter((a) => wanted.includes(a));
}

/**
 * The network a request came from, coarsely: the first 24 bits of an IPv4
 * address or the first 48 of an IPv6 one. Null if the text is not an address.
 */
export function networkPrefix(ip: string): string | null {
  const v4 = /^(?:::ffff:)?(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/i.exec(ip);
  if (v4 !== null) {
    const octets = v4.slice(1, 5).map(Number);
    if (octets.some((o) => o > 255)) return null;
    return `4:${octets.slice(0, 3).join('.')}`;
  }
  if (!/^[0-9a-f:]+$/i.test(ip) || !ip.includes(':')) return null;
  const halves = ip.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] === '' || halves[0] === undefined ? [] : halves[0].split(':');
  const rest = halves[1] === undefined || halves[1] === '' ? [] : halves[1].split(':');
  if (halves.length === 1 && head.length !== 8) return null;
  if (head.length + rest.length > 8) return null;
  const groups = [
    ...head,
    ...new Array<string>(halves.length === 2 ? 8 - head.length - rest.length : 0).fill('0'),
    ...rest,
  ];
  if (groups.length !== 8 || groups.some((g) => g.length === 0 || g.length > 4)) return null;
  return `6:${groups
    .slice(0, 3)
    .map((g) => g.toLowerCase().padStart(4, '0'))
    .join(':')}`;
}

async function saltFor(db: D1Database, day: string): Promise<Uint8Array<ArrayBuffer>> {
  const fresh = crypto.getRandomValues(new Uint8Array(32));
  await db
    .prepare('INSERT INTO salts (day, salt) VALUES (?, ?) ON CONFLICT (day) DO NOTHING')
    .bind(day, fresh)
    .run();
  const row = await db
    .prepare('SELECT salt FROM salts WHERE day = ?')
    .bind(day)
    .first<{ salt: ArrayBuffer | number[] }>();
  if (row === null) throw new Error('no salt');
  return new Uint8Array(row.salt);
}

/**
 * The slot the month-long counter and its salt are filed under: a "day" after the month's last and
 * before the next month's first, so the daily job removes them on the second day of the next month.
 */
export const MONTH_SLOT = (day: string): string => `${day.slice(0, 7)}-39`;

/**
 * A stand-in for the network that cannot be turned back into it once the salt is gone. `slot` is a
 * day, or a month's slot; each has its own salt, so the two stand-ins for one network are unrelated.
 */
async function networkKey(request: Request, db: D1Database, slot: string): Promise<string> {
  const prefix = networkPrefix(request.headers.get('cf-connecting-ip') ?? '') ?? 'unknown';
  return toHex(await hmacSha256(await saltFor(db, slot), prefix)).slice(0, 32);
}

/** Add to a counter and say what it now reads. */
async function count(db: D1Database, key: string, day: string, by = 1): Promise<number> {
  const row = await db
    .prepare(
      'INSERT INTO counters (key, day, n) VALUES (?, ?, ?) ON CONFLICT (key, day) DO UPDATE SET n = n + excluded.n RETURNING n',
    )
    .bind(key, day, by)
    .first<{ n: number }>();
  return row?.n ?? Number.MAX_SAFE_INTEGER;
}

async function read(db: D1Database, key: string, day: string): Promise<number> {
  const row = await db
    .prepare('SELECT n FROM counters WHERE key = ? AND day = ?')
    .bind(key, day)
    .first<{ n: number }>();
  return row?.n ?? 0;
}

/** The body as JSON, or a refusal. Reads no more than the limit allows. */
async function body(request: Request): Promise<{ value: unknown } | Response> {
  const type = (request.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase();
  if (type !== 'application/json') return refuse(415, 'content-type');
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (declared > LIMITS.bodyBytes) return refuse(413, 'too-large');
  const reader = request.body?.getReader();
  if (reader === undefined) return refuse(400, 'invalid');
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = (await reader.read()) as { done: boolean; value?: Uint8Array };
    if (done || value === undefined) break;
    size += value.byteLength;
    if (size > LIMITS.bodyBytes) {
      await reader.cancel();
      return refuse(413, 'too-large');
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return {
      value: JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown,
    };
  } catch {
    return refuse(400, 'invalid');
  }
}

const placeholders = (n: number): string => new Array<string>(n).fill('?').join(', ');

async function contribute(request: Request, env: Env, now: Date): Promise<Response> {
  if (env.ACCEPTING !== 'true') return refuse(503, 'not-accepting');
  const parsedBody = await body(request);
  if (parsedBody instanceof Response) return parsedBody;
  const parsed = parseSubmission(parsedBody.value);
  if (!parsed.ok) return refuse(400, 'invalid');
  const submission = parsed.value;
  if (!pilotAreas(env).includes(submission.area)) return refuse(403, 'area-not-open');
  if (!openMonths(now).includes(submission.month)) return refuse(410, 'month-closed');

  const db = env.DB;
  const day = vancouverDay(now);
  const network = await networkKey(request, db, day);
  if ((await count(db, `n:${network}:requests`, day)) > POLICY.networkRequestsPerDay)
    return refuse(429, 'network-limit');

  const pseudonym = await storedHash(submission.pseudonym);
  const held = await db
    .prepare(
      'SELECT count(*) AS n, min(area) AS area, min(month) AS month FROM contributions WHERE pseudonym_hash = ?',
    )
    .bind(pseudonym)
    .first<{ n: number; area: string | null; month: string | null }>();
  const heldCount = held?.n ?? 0;
  if (heldCount > 0 && (held?.area !== submission.area || held.month !== submission.month))
    return refuse(409, 'pseudonym-bound');

  const hashed = await Promise.all(
    submission.records.map(async (r) => ({ record: r, rid: await storedHash(r.rid) })),
  );
  const known = await db
    .prepare(
      `SELECT rid_hash FROM contributions WHERE rid_hash IN (${placeholders(hashed.length)})`,
    )
    .bind(...hashed.map((h) => h.rid))
    .all<{ rid_hash: string }>();
  const seen = new Set(known.results.map((r) => r.rid_hash));
  const fresh = hashed.filter((h) => !seen.has(h.rid));
  if (fresh.length === 0) return json(200, { accepted: 0, duplicates: hashed.length });

  const pseudonymKey = `p:${pseudonym}`;
  const sentToday = await read(db, pseudonymKey, day);
  if (heldCount === 0 && sentToday === 0) {
    // A pseudonym not seen before. One network may bring only so many in a day, and so may the world.
    if ((await count(db, `n:${network}:new`, day)) > POLICY.networkNewPerDay)
      return refuse(429, 'network-limit');
    const slot = MONTH_SLOT(day);
    if (
      (await count(db, `m:${await networkKey(request, db, slot)}:new`, slot)) >
      POLICY.networkNewPerMonth
    )
      return refuse(429, 'network-limit');
    if ((await count(db, 'g:new', day)) > POLICY.globalNewPerDay)
      return refuse(429, 'closed-today');
  }
  if (heldCount + fresh.length > LIMITS.perMonth) return refuse(429, 'month-limit');
  if ((await count(db, pseudonymKey, day, fresh.length)) > LIMITS.perDay)
    return refuse(429, 'day-limit');

  const insert = db.prepare(
    'INSERT INTO contributions (rid_hash, pseudonym_hash, month, area, day_type, day_part, category, length, measured) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (rid_hash) DO NOTHING',
  );
  let results: D1Result[];
  try {
    results = await db.batch(
      fresh.map(({ record, rid }) =>
        insert.bind(
          rid,
          pseudonym,
          submission.month,
          submission.area,
          record.dayType,
          record.dayPart,
          record.category,
          record.length,
          record.measured ? 1 : 0,
        ),
      ),
    );
  } catch {
    // A database rule refused the batch: two requests raced past a check above. Nothing was stored.
    return refuse(409, 'conflict');
  }
  const accepted = results.reduce((s, r) => s + r.meta.changes, 0);
  return json(200, { accepted, duplicates: hashed.length - accepted });
}

async function remove(request: Request, env: Env, now: Date): Promise<Response> {
  // Deletion is never switched off, and works for any area and any month.
  const parsedBody = await body(request);
  if (parsedBody instanceof Response) return parsedBody;
  const parsed = parseDeletion(parsedBody.value);
  if (!parsed.ok) return refuse(400, 'invalid');
  const db = env.DB;
  const day = vancouverDay(now);
  const network = await networkKey(request, db, day);
  if ((await count(db, `n:${network}:requests`, day)) > POLICY.networkRequestsPerDay)
    return refuse(429, 'network-limit');
  let deleted = 0;
  for (const item of parsed.value.items) {
    const pseudonym = await storedHash(item.pseudonym);
    if (item.rids === undefined) {
      const result = await db
        .prepare('DELETE FROM contributions WHERE pseudonym_hash = ?')
        .bind(pseudonym)
        .run();
      deleted += result.meta.changes;
      await db.prepare('DELETE FROM counters WHERE key = ?').bind(`p:${pseudonym}`).run();
    } else {
      const rids = await Promise.all(item.rids.map((rid) => storedHash(rid)));
      const result = await db
        .prepare(
          `DELETE FROM contributions WHERE pseudonym_hash = ? AND rid_hash IN (${placeholders(rids.length)})`,
        )
        .bind(pseudonym, ...rids)
        .run();
      deleted += result.meta.changes;
    }
  }
  return json(200, { deleted });
}

async function cells(env: Env): Promise<Response> {
  const rows = await env.DB.prepare(
    'SELECT month, area, cell FROM published ORDER BY month DESC, area',
  ).all<{ month: string; area: AreaName; cell: string }>();
  const months = new Map<string, Partial<Record<AreaName, AreaCell>>>();
  for (const row of rows.results) {
    let areas = months.get(row.month);
    if (areas === undefined) {
      areas = {};
      months.set(row.month, areas);
    }
    areas[row.area] = JSON.parse(row.cell) as AreaCell;
  }
  const document: CellsDocument = {
    format: CELLS_FORMAT,
    version: 1,
    synthetic: false,
    k: K,
    areaMinimum: AREA_MIN,
    pilotAreas: pilotAreas(env),
    months: [...months].map(([month, areas]) => ({ month, areas })),
  };
  return json(200, document, {
    'cache-control': 'public, max-age=3600',
    'access-control-allow-origin': '*',
  });
}

function status(env: Env, now: Date): Response {
  const areas = pilotAreas(env);
  return json(
    200,
    {
      format: 'noise-log-crowd-status',
      version: 1,
      accepting: env.ACCEPTING === 'true' && areas.length > 0,
      pilotAreas: areas,
      openMonths: openMonths(now),
    },
    { 'access-control-allow-origin': '*' },
  );
}

export async function handle(request: Request, env: Env, now: Date): Promise<Response> {
  try {
    const url = new URL(request.url);
    const route = url.pathname;
    if (url.search !== '') return refuse(400, 'invalid');
    if (route === '/v1/cells' || route === '/v1/status') {
      if (request.method !== 'GET') return refuse(405, 'method', { allow: 'GET' });
      return route === '/v1/cells' ? await cells(env) : status(env, now);
    }
    if (route === '/v1/contributions' || route === '/v1/delete') {
      const cors = { 'access-control-allow-origin': env.ALLOWED_ORIGIN, vary: 'Origin' };
      if (request.method === 'OPTIONS')
        return new Response(null, {
          status: 204,
          headers: {
            ...cors,
            'access-control-allow-methods': 'POST',
            'access-control-allow-headers': 'content-type',
            'access-control-max-age': '86400',
          },
        });
      if (request.method !== 'POST') return refuse(405, 'method', { allow: 'POST, OPTIONS' });
      // Not authentication: a script can send any Origin. It keeps other websites' pages out.
      if (request.headers.get('origin') !== env.ALLOWED_ORIGIN) return refuse(403, 'origin');
      const response =
        route === '/v1/contributions'
          ? await contribute(request, env, now)
          : await remove(request, env, now);
      for (const [name, value] of Object.entries(cors)) response.headers.set(name, value);
      return response;
    }
    return refuse(404, 'not-found');
  } catch {
    // Deliberately silent. An error message could carry a piece of someone's request.
    return refuse(500, 'server');
  }
}

/* The daily job. */

const addDays = (day: string, days: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

export interface DailyReport {
  expiredRecords: number;
  published: number;
}

/**
 * Delete what is due, then publish every closed month whose records are still
 * held, from scratch, so that a deletion since the last run is reflected.
 * Months whose records have expired keep the figures they last had.
 */
export async function runDaily(env: Env, now: Date): Promise<DailyReport> {
  const db = env.DB;
  const today = vancouverDay(now);
  const yesterday = addDays(today, -1);
  await db.batch([
    db.prepare('DELETE FROM counters WHERE day < ?').bind(yesterday),
    db.prepare('DELETE FROM salts WHERE day < ?').bind(yesterday),
  ]);

  const held = await db
    .prepare('SELECT DISTINCT month FROM contributions ORDER BY month')
    .all<{ month: string }>();
  let expiredRecords = 0;
  const closed: string[] = [];
  for (const { month } of held.results) {
    if (expiryDay(month) <= today) {
      const result = await db
        .prepare('DELETE FROM contributions WHERE month = ?')
        .bind(month)
        .run();
      expiredRecords += result.meta.changes;
    } else if (isClosed(month, now)) closed.push(month);
  }

  // A closed month still within retention but with no records left has had everything deleted.
  let month = previousMonth(today.slice(0, 7));
  const recent: string[] = [];
  while (expiryDay(month) > today) {
    if (isClosed(month, now)) recent.push(month);
    month = previousMonth(month);
  }

  let published = 0;
  for (const m of new Set([...closed, ...recent])) {
    const rows = await db
      .prepare(
        'SELECT area, pseudonym_hash, day_type, day_part, category, length, measured FROM contributions WHERE month = ?',
      )
      .bind(m)
      .all<{
        area: AreaName;
        pseudonym_hash: string;
        day_type: Row['dayType'];
        day_part: Row['dayPart'];
        category: Row['category'];
        length: Row['length'];
        measured: number;
      }>();
    const byArea = new Map<AreaName, Row[]>();
    for (const r of rows.results) {
      const row: Row = {
        device: r.pseudonym_hash,
        dayType: r.day_type,
        dayPart: r.day_part,
        category: r.category,
        length: r.length,
        measured: r.measured === 1,
      };
      const list = byArea.get(r.area);
      if (list === undefined) byArea.set(r.area, [row]);
      else list.push(row);
    }
    const statements: D1PreparedStatement[] = [];
    for (const area of VANCOUVER_LOCAL_AREAS) {
      const cell = aggregateArea(byArea.get(area) ?? [], daysInMonth(m));
      if (cell === null) {
        statements.push(
          db.prepare('DELETE FROM published WHERE month = ? AND area = ?').bind(m, area),
        );
      } else {
        published++;
        statements.push(
          db
            .prepare(
              'INSERT INTO published (month, area, cell) VALUES (?, ?, ?) ON CONFLICT (month, area) DO UPDATE SET cell = excluded.cell',
            )
            .bind(m, area, JSON.stringify(cell)),
        );
      }
    }
    await db.batch(statements);
  }
  return { expiredRecords, published };
}
