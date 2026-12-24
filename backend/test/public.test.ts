import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { VANCOUVER_LOCAL_AREAS } from '../../src/core/contribution.ts';
import { AREA_MIN, K, parseCellsDocument } from '../../src/core/crowd/aggregate.ts';
import { storedHash } from '../../src/core/crowd/pseudonym.ts';
import { handle, runDaily } from '../src/app.ts';
import {
  Device,
  ORIGIN,
  at,
  crowd,
  get,
  local,
  post,
  publishedCells,
  quarterAtNight,
  record,
  send,
  type Local,
} from './harness.ts';

/**
 * D1 has no public key and no row-level security: nothing reaches the
 * database except through the Worker. So "what can the public read" is "what
 * can any request to the Worker get back", and that is what is tested here.
 */
describe('what anyone can read', () => {
  let l: Local;
  let devices: Device[];
  const secrets: string[] = [];
  const NOW = at('2026-11-20');

  beforeAll(async () => {
    l = await local();
    // October, Kitsilano: 20 contributors, a quarter of each one's records at night. Four of them also have an alarm.
    devices = await crowd(l, '2026-10', 'Kitsilano', AREA_MIN, at('2026-10-20'), (i) => [
      ...quarterAtNight(),
      ...(i < K - 1 ? [record({ dayPart: 'evening', category: 'alarm' })] : []),
    ]);
    // October, Mount Pleasant: one short of the minimum.
    await crowd(l, '2026-10', 'Mount Pleasant', AREA_MIN - 1, at('2026-10-21'), quarterAtNight);
    // November, still open: plenty of contributors, and none of it may show.
    await crowd(l, '2026-11', 'Kitsilano', 30, at('2026-11-10'), quarterAtNight);
    await runDaily(l.env, at('2026-11-08'));
    await runDaily(l.env, NOW);
    for (const d of devices) {
      const p = await d.pseudonym('2026-10');
      secrets.push(p, await storedHash(p));
    }
    const rows = await l.db
      .prepare('SELECT rid_hash, pseudonym_hash FROM contributions')
      .all<{ rid_hash: string; pseudonym_hash: string }>();
    for (const r of rows.results) secrets.push(r.rid_hash, r.pseudonym_hash);
  }, 300_000);
  afterAll(() => l.close());

  it('publishes a closed month for an area with enough contributors, in the documented shape', async () => {
    const document = await publishedCells(l, NOW);
    expect(document.synthetic).toBe(false);
    expect(document.months.map((m) => m.month)).toEqual(['2026-10']);
    expect(Object.keys(document.months[0]?.areas ?? {})).toEqual(['Kitsilano']);
    const cell = document.months[0]?.areas.Kitsilano;
    expect(cell).toMatchObject({
      contributors: '20-49',
      perContributorWeek: 1,
      // Four contributors have a fifth record, in the evening. Each figure is rounded on its own, so they need not sum to 100.
      dayPart: { night: 25, morning: 25, afternoon: 25, evening: 30 },
      dayType: { weekday: null, weekend: null },
      how: { measured: null, 'from-memory': null },
    });
  });

  it('shows nothing for an area one contributor short, and nothing for a month still open', async () => {
    const document = await publishedCells(l, NOW);
    expect(JSON.stringify(document.months)).not.toContain('Mount Pleasant');
    expect(JSON.stringify(document)).not.toContain('2026-11');
  });

  it('withholds a figure with fewer than five contributors behind it, and a second so it cannot be subtracted', async () => {
    const cell = (await publishedCells(l, NOW)).months[0]?.areas.Kitsilano;
    // Four contributors logged an alarm: withheld, and indistinguishable from kinds nobody logged.
    expect(cell?.category.alarm).toBeNull();
    expect(cell?.category.animals).toBeNull();
    expect(cell?.category.music).toBe(25);
    // Every record was on a weekday and measured. The other side is "fewer than five", so both sides are withheld.
    expect(cell?.dayType).toEqual({ weekday: null, weekend: null });
  });

  it('answers only four routes, and no response to anything carries a stored value', async () => {
    const paths = [
      '/',
      '/v1',
      '/v1/',
      '/v1/cells',
      '/v1/status',
      '/v1/contributions',
      '/v1/delete',
      '/v1/contributions/',
      '/v1/contributions/1',
      '/v1/cells/Kitsilano',
      '/v1/raw',
      '/v1/export',
      '/v1/admin',
      '/v1/debug',
      '/v1/counters',
      '/v1/salts',
      '/v1/published',
      '/contributions',
      '/rest/v1/contributions',
      '/v1/cells.json',
      '/v1/cells%00',
      '/v1/../v1/contributions',
      '/v2/cells',
      '/.env',
      '/wrangler.jsonc',
      '/v1/cells;select',
      "/v1/cells'%20OR%201=1--",
    ];
    const seen = new Map<string, number>();
    for (const path of paths) {
      for (const method of ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
        for (const query of ['', '?select=*', '?month=2026-11', '?area=Mount%20Pleasant&k=1']) {
          const request = new Request(`https://crowd.invalid${path}${query}`, {
            method,
            headers: {
              origin: ORIGIN,
              'content-type': 'application/json',
              'cf-connecting-ip': '203.0.113.9',
            },
            ...(method === 'GET' || method === 'HEAD' ? {} : { body: '{}' }),
          });
          const response = await handle(request, l.env, NOW);
          const text = await response.text();
          for (const secret of secrets)
            if (text.includes(secret))
              throw new Error(`${method} ${path}${query} leaked a stored value`);
          expect(text, `${method} ${path}${query}`).not.toMatch(/[0-9a-f]{64}/);
          expect(text).not.toContain('"Mount Pleasant":');
          seen.set(`${response.status}`, (seen.get(`${response.status}`) ?? 0) + 1);
          if (response.status === 200) {
            expect(['/v1/cells', '/v1/status']).toContain(path);
            expect(method).toBe('GET');
            expect(query).toBe('');
          }
        }
      }
    }
    expect(seen.get('200')).toBe(2);
    expect(seen.has('500')).toBe(false);
  });

  it('the status route says what is open and nothing about what is held', async () => {
    const result = await send(l, get('/v1/status'), NOW);
    expect(result.body).toEqual({
      format: 'noise-log-crowd-status',
      version: 1,
      accepting: true,
      pilotAreas: ['Kitsilano', 'Mount Pleasant'],
      openMonths: ['2026-11'],
    });
  });

  it('a submission response says how many were stored and nothing else', async () => {
    const device = new Device();
    const result = await send(
      l,
      post('/v1/contributions', await device.submission('2026-11', 'Kitsilano'), { ip: device.ip }),
      NOW,
    );
    expect(Object.keys(result.body).sort()).toEqual(['accepted', 'duplicates']);
  });

  it('a cells document that is not in the documented shape does not parse', () => {
    const good = {
      format: 'noise-log-crowd-cells',
      version: 1,
      synthetic: false,
      k: 5,
      areaMinimum: 20,
      pilotAreas: [],
      months: [],
    };
    expect(parseCellsDocument(good, VANCOUVER_LOCAL_AREAS)).not.toBeNull();
    const cell = {
      contributors: '20-49',
      perContributorWeek: 1.5,
      dayPart: { night: 25, morning: 25, afternoon: 25, evening: 25 },
      dayType: { weekday: 60, weekend: 40 },
      category: Object.fromEntries(
        [
          'construction',
          'music',
          'voices',
          'impact',
          'machinery',
          'vehicles',
          'animals',
          'alarm',
          'other',
        ].map((c) => [c, null]),
      ),
      length: { 'under-5-min': null, '5-to-60-min': null, 'over-1-h': null },
      how: { measured: null, 'from-memory': null },
    };
    const withCell = (c: unknown): unknown => ({
      ...good,
      months: [{ month: '2026-10', areas: { Kitsilano: c } }],
    });
    expect(parseCellsDocument(withCell(cell), VANCOUVER_LOCAL_AREAS)).not.toBeNull();
    for (const bad of [
      { ...good, k: 1 },
      { ...good, areaMinimum: 2 },
      { ...good, extra: 1 },
      withCell({ ...cell, contributors: '3' }),
      withCell({ ...cell, contributors: 21 }),
      withCell({ ...cell, devices: ['abc'] }),
      withCell({ ...cell, dayPart: { ...cell.dayPart, night: 27 } }),
      withCell({ ...cell, dayPart: { ...cell.dayPart, '03:00': 5 } }),
      withCell({ ...cell, perContributorWeek: 1.37 }),
      { ...good, months: [{ month: '2026-10', areas: { '1234 Example St': cell } }] },
      { ...good, months: [{ month: '2026-10-05', areas: {} }] },
    ])
      expect(
        parseCellsDocument(bad, VANCOUVER_LOCAL_AREAS),
        JSON.stringify(bad).slice(0, 80),
      ).toBeNull();
  });
});
