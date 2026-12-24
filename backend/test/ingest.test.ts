import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { storedHash } from '../../src/core/crowd/pseudonym.ts';
import { LIMITS, RECORD_KEYS, SUBMISSION_KEYS } from '../../src/core/crowd/record.ts';
import {
  Device,
  ORIGIN,
  at,
  freshIp,
  get,
  local,
  post,
  randomRecord,
  record,
  rowCount,
  seeded,
  send,
  type Local,
} from './harness.ts';

const NOW = at('2026-11-18');

describe('ingestion', () => {
  let l: Local;
  beforeAll(async () => {
    l = await local();
  });
  afterAll(() => l.close());

  it('stores a valid submission as hashes and six short values, and nothing else', async () => {
    const device = new Device();
    const r = record({
      category: 'construction',
      dayPart: 'morning',
      dayType: 'weekend',
      length: 'over-1-h',
      measured: false,
    });
    const submission = await device.submission('2026-11', 'Mount Pleasant', [r]);
    const result = await send(l, post('/v1/contributions', submission, { ip: device.ip }), NOW);
    expect(result.status).toBe(200);
    expect(result.body).toEqual({ accepted: 1, duplicates: 0 });
    const rows = await l.db.prepare('SELECT * FROM contributions').all();
    expect(rows.results).toEqual([
      {
        rid_hash: await storedHash(r.rid),
        pseudonym_hash: await storedHash(submission.pseudonym),
        month: '2026-11',
        area: 'Mount Pleasant',
        day_type: 'weekend',
        day_part: 'morning',
        category: 'construction',
        length: 'over-1-h',
        measured: 0,
      },
    ]);
    expect(result.response.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    expect(result.response.headers.get('cache-control')).toBe('no-store');
  });

  it('treats a retry as a retry', async () => {
    const device = new Device();
    const submission = await device.submission('2026-11', 'Kitsilano', [record(), record()]);
    const before = await rowCount(l.db);
    expect(
      (await send(l, post('/v1/contributions', submission, { ip: device.ip }), NOW)).body,
    ).toEqual({ accepted: 2, duplicates: 0 });
    expect(
      (await send(l, post('/v1/contributions', submission, { ip: device.ip }), NOW)).body,
    ).toEqual({ accepted: 0, duplicates: 2 });
    const more = { ...submission, records: [...submission.records, record()] };
    expect((await send(l, post('/v1/contributions', more, { ip: device.ip }), NOW)).body).toEqual({
      accepted: 1,
      duplicates: 2,
    });
    expect(await rowCount(l.db)).toBe(before + 3);
  });

  it('refuses another website, a missing origin, and anything that is not JSON', async () => {
    const device = new Device();
    const submission = await device.submission('2026-11', 'Kitsilano');
    const before = await rowCount(l.db);
    expect(
      (
        await send(
          l,
          post('/v1/contributions', submission, { origin: 'https://evil.example' }),
          NOW,
        )
      ).status,
    ).toBe(403);
    expect(
      (await send(l, post('/v1/contributions', submission, { origin: null }), NOW)).status,
    ).toBe(403);
    expect(
      (
        await send(
          l,
          post('/v1/contributions', submission, { origin: `${ORIGIN}.evil.example` }),
          NOW,
        )
      ).status,
    ).toBe(403);
    expect(
      (await send(l, post('/v1/contributions', submission, { contentType: 'text/plain' }), NOW))
        .status,
    ).toBe(415);
    expect(
      (await send(l, post('/v1/contributions', submission, { contentType: null }), NOW)).status,
    ).toBe(415);
    expect((await send(l, get('/v1/contributions'), NOW)).status).toBe(405);
    expect(await rowCount(l.db)).toBe(before);
  });

  it('accepts only the pilot areas and only open months', async () => {
    const device = new Device();
    const before = await rowCount(l.db);
    const to = async (
      month: string,
      area: 'Kitsilano' | 'Downtown',
      now: Date,
    ): Promise<[number, unknown]> => {
      const d = new Device();
      const result = await send(
        l,
        post('/v1/contributions', await d.submission(month, area), { ip: device.ip }),
        now,
      );
      return [result.status, result.body['error']];
    };
    expect(await to('2026-11', 'Downtown', NOW)).toEqual([403, 'area-not-open']);
    expect(await to('2026-10', 'Kitsilano', NOW)).toEqual([410, 'month-closed']);
    expect(await to('2026-12', 'Kitsilano', NOW)).toEqual([410, 'month-closed']);
    expect(await to('2025-11', 'Kitsilano', NOW)).toEqual([410, 'month-closed']);
    expect(await rowCount(l.db)).toBe(before);
    // Last month stays open for the first week of this one, and then closes.
    expect((await to('2026-10', 'Kitsilano', at('2026-11-07')))[0]).toBe(200);
    expect(await to('2026-10', 'Kitsilano', at('2026-11-08'))).toEqual([410, 'month-closed']);
  });

  it('accepts nothing when collection is off, which is how it ships', async () => {
    const off = { ...l, env: { ...l.env, ACCEPTING: 'false' } };
    const device = new Device();
    const result = await send(
      off,
      post('/v1/contributions', await device.submission('2026-11', 'Kitsilano')),
      NOW,
    );
    expect([result.status, result.body['error']]).toEqual([503, 'not-accepting']);
    const none = { ...l, env: { ...l.env, PILOT_AREAS: '' } };
    expect(
      (
        await send(
          none,
          post('/v1/contributions', await device.submission('2026-11', 'Kitsilano')),
          NOW,
        )
      ).status,
    ).toBe(403);
    const status = await send(none, get('/v1/status'), NOW);
    expect(status.body).toMatchObject({ accepting: false, pilotAreas: [] });
  });

  it('refuses a body over the limit without reading it all', async () => {
    const before = await rowCount(l.db);
    const big = JSON.stringify({ pad: 'x'.repeat(LIMITS.bodyBytes) });
    expect((await send(l, post('/v1/contributions', null, { raw: big }), NOW)).status).toBe(413);
    const invalidUtf8 = new Uint8Array([0x7b, 0x22, 0xff, 0xfe, 0x22, 0x7d]);
    expect((await send(l, post('/v1/contributions', null, { raw: invalidUtf8 }), NOW)).status).toBe(
      400,
    );
    expect(
      (await send(l, post('/v1/contributions', null, { raw: '{"format":' }), NOW)).status,
    ).toBe(400);
    expect(await rowCount(l.db)).toBe(before);
  });

  it('fuzz: 1,500 damaged submissions are all refused with a 4xx and store nothing', async () => {
    const random = seeded(20261224);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)] as T;
    const junk = (): unknown =>
      pick<unknown>([
        null,
        true,
        0,
        -1,
        1.5,
        1e308,
        '',
        ' ',
        'music ',
        'Music',
        'night\u0000',
        '../../etc/passwd',
        "'; DROP TABLE contributions; --",
        '1234 Example St, unit 302',
        'x'.repeat(300),
        [],
        {},
        [1],
        { $ne: null },
        '2026-11-18T03:12:55Z',
        '03:12',
        62.5,
        '49.2827,-123.1207',
        '\u202e',
        'a'.repeat(42),
        'b'.repeat(23),
      ]);
    const device = new Device();
    const before = await rowCount(l.db);
    const statuses = new Map<number, number>();
    const ip = freshIp();
    for (let i = 0; i < 1500; i++) {
      const base = (await device.submission('2026-11', 'Kitsilano', [
        randomRecord(random),
        randomRecord(random),
      ])) as unknown as Record<string, unknown>;
      const records = base['records'] as Record<string, unknown>[];
      const kind = Math.floor(random() * 9);
      if (kind === 0) base[pick(SUBMISSION_KEYS)] = junk();
      else if (kind === 1) delete base[pick(SUBMISSION_KEYS)];
      else if (kind === 2)
        base[
          pick([
            'note',
            'address',
            'lat',
            'hour',
            'date',
            'aboveDb',
            'deviceClass',
            'ip',
            'constructor',
            'toString',
            'id',
          ])
        ] = junk();
      else if (kind === 3) (records[0] as Record<string, unknown>)[pick(RECORD_KEYS)] = junk();
      else if (kind === 4) delete (records[0] as Record<string, unknown>)[pick(RECORD_KEYS)];
      else if (kind === 5)
        (records[1] as Record<string, unknown>)[
          pick([
            'note',
            'hour',
            'date',
            'weekday',
            'aboveDb',
            'bands',
            'cMinusA',
            'clipped',
            'processing',
          ])
        ] = junk();
      else if (kind === 6)
        (records[1] as Record<string, unknown>)['rid'] = (records[0] as Record<string, unknown>)[
          'rid'
        ];
      else if (kind === 7)
        base['records'] = pick<unknown>([
          [],
          [null],
          [[]],
          new Array(LIMITS.batch + 1).fill(records[0]),
          'records',
          { 0: records[0] },
        ]);
      else base['version'] = pick<unknown>([0, 2, '1', 1.0001, null]);
      let raw = JSON.stringify(base);
      if (kind === 2 && random() < 0.3) raw = raw.replace('{', '{"__proto__":{"area":"Downtown"},');
      // Every refusal here must come from validation, so each request gets a network of its own.
      const result = await send(
        l,
        post('/v1/contributions', null, { raw, ip: random() < 0.5 ? ip : freshIp() }),
        NOW,
      );
      statuses.set(result.status, (statuses.get(result.status) ?? 0) + 1);
      if (result.status === 200 || result.status >= 500)
        throw new Error(`accepted or crashed on: ${raw}`);
    }
    expect(await rowCount(l.db)).toBe(before);
    expect([...statuses.keys()].every((s) => s === 400 || s === 429)).toBe(true);
    expect(statuses.get(400) ?? 0).toBeGreaterThan(1300);
  });

  it('fuzz: 300 valid submissions are stored exactly as sent', async () => {
    const random = seeded(7);
    for (let i = 0; i < 300; i++) {
      const device = new Device();
      const records = Array.from({ length: 1 + Math.floor(random() * 4) }, () =>
        randomRecord(random),
      );
      const area = random() < 0.5 ? 'Kitsilano' : 'Mount Pleasant';
      const submission = await device.submission('2026-11', area, records);
      // The whole service takes only so many new contributors a day, so the 300 arrive over three.
      const now = at(`2026-11-${19 + Math.floor(i / 100)}`);
      const result = await send(l, post('/v1/contributions', submission, { ip: device.ip }), now);
      expect(result.body).toEqual({ accepted: records.length, duplicates: 0 });
      const stored = await l.db
        .prepare('SELECT * FROM contributions WHERE pseudonym_hash = ? ORDER BY rid_hash')
        .bind(await storedHash(submission.pseudonym))
        .all();
      const expected = await Promise.all(
        records.map(async (r) => ({
          rid_hash: await storedHash(r.rid),
          pseudonym_hash: await storedHash(submission.pseudonym),
          month: '2026-11',
          area,
          day_type: r.dayType,
          day_part: r.dayPart,
          category: r.category,
          length: r.length,
          measured: r.measured ? 1 : 0,
        })),
      );
      expect(stored.results).toEqual(expected.sort((a, b) => a.rid_hash.localeCompare(b.rid_hash)));
    }
  });
});
