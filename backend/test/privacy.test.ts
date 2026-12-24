import { readFileSync, readdirSync } from 'node:fs';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { storedHash } from '../../src/core/crowd/pseudonym.ts';
import { runDaily } from '../src/app.ts';
import { Device, at, dump, local, post, record, rowCount, send, type Local } from './harness.ts';

const read = (path: string): string =>
  readFileSync(new URL(path, import.meta.url).pathname, 'utf8');
const SOURCES = readdirSync(new URL('../src/', import.meta.url).pathname).map((name) => ({
  name,
  text: read(`../src/${name}`),
}));

describe('what the backend keeps about a request', () => {
  let l: Local;
  beforeAll(async () => {
    l = await local();
  });
  afterAll(() => l.close());

  it('stores no address, no part of one, no user agent, and no handle in the clear', async () => {
    const device = new Device();
    const r = record();
    const submission = await device.submission('2026-11', 'Kitsilano', [r]);
    const agent = 'DistinctiveAgent/9.9 (Pixel 11; Android 17) Mobile';
    for (const ip of ['203.0.113.77', '2001:db8:abcd:12:3456:789a:bcde:f012']) {
      const request = post('/v1/contributions', submission, { ip, userAgent: agent });
      request.headers.set('referer', 'https://achultman.github.io/noise-log/#/entry/abc123');
      request.headers.set('accept-language', 'fr-CA,fr;q=0.9');
      request.headers.set('cookie', 'session=should-never-be-read');
      request.headers.set('x-forwarded-for', '198.18.0.1');
      expect((await send(l, request, at('2026-11-18'))).status).toBe(200);
    }
    const everything = await dump(l.db);
    for (const forbidden of [
      '203.0.113',
      '203.0',
      '113.77',
      '2001:db8',
      '0db8',
      'abcd:12',
      'f012',
      '198.18',
      'Distinctive',
      'Pixel',
      'Android',
      'Mobile',
      'achultman',
      'entry/abc123',
      'fr-CA',
      'session=',
      submission.pseudonym,
      r.rid,
      device.secret,
      '2026-11-18T',
      ':00:00',
      '20:00',
    ])
      expect(everything, forbidden).not.toContain(forbidden);
    // What is there: the two hashes, the six values, and counters keyed by hashes.
    expect(everything).toContain(await storedHash(submission.pseudonym));
    expect(everything).toContain(await storedHash(r.rid));
  });

  it('keeps the day a pseudonym sent on, and the salted network counters, for two days; one salted count for the month', async () => {
    const counters = await l.db
      .prepare('SELECT key, day, n FROM counters ORDER BY key')
      .all<{ key: string; day: string; n: number }>();
    expect(counters.results.map((c) => c.key.replace(/[0-9a-f]{32,64}/, '<hash>')).sort()).toEqual(
      [
        'g:new',
        'm:<hash>:new',
        'n:<hash>:new',
        'n:<hash>:requests',
        'n:<hash>:requests',
        'p:<hash>',
      ].sort(),
    );
    expect(counters.results.map((c) => c.day).sort()).toEqual([
      ...new Array<string>(5).fill('2026-11-18'),
      '2026-11-39',
    ]);
    await runDaily(l.env, at('2026-11-20'));
    // From here nothing stored says on what day the record arrived, or links it to a network.
    const left = await dump(l.db);
    expect(left).not.toContain('2026-11-18');
    // One thing about the network outlives the two days: a salted count of new contributors from it this month.
    const kept = await l.db
      .prepare('SELECT key, day, n FROM counters')
      .all<{ key: string; day: string; n: number }>();
    expect(kept.results).toHaveLength(1);
    expect(kept.results[0]).toMatchObject({ day: '2026-11-39', n: 1 });
    expect(kept.results[0]?.key).toMatch(/^m:[0-9a-f]{32}:new$/);
    expect(await rowCount(l.db, 'salts')).toBe(1);
    // It goes on the second day of the next month.
    await runDaily(l.env, at('2026-12-01'));
    expect(await rowCount(l.db, 'counters')).toBe(1);
    await runDaily(l.env, at('2026-12-02'));
    expect(await rowCount(l.db, 'counters')).toBe(0);
    expect(await rowCount(l.db, 'salts')).toBe(0);
  });

  it('the same network on two days leaves two unrelated counter keys', async () => {
    const keyOn = async (day: string): Promise<string> => {
      const device = new Device();
      await send(
        l,
        post('/v1/contributions', await device.submission('2026-12', 'Kitsilano'), {
          ip: '192.0.2.44',
        }),
        at(day),
      );
      const row = await l.db
        .prepare("SELECT key FROM counters WHERE day = ? AND key LIKE 'n:%:new'")
        .bind(day)
        .first<{ key: string }>();
      return row?.key ?? '';
    };
    const a = await keyOn('2026-12-21');
    const b = await keyOn('2026-12-22');
    expect(a).toMatch(/^n:[0-9a-f]{32}:new$/);
    expect(b).not.toBe(a);
  });
});

describe('the source, held to its own claims', () => {
  it('never logs', () => {
    for (const { name, text } of SOURCES) {
      expect(text, name).not.toMatch(/console\s*\./);
      expect(text, name).not.toMatch(/\bwaitUntil\b|\btail\b|analytics|sentry|logpush/i);
    }
  });

  it('reads four request headers and never the platform\u2019s geolocation', () => {
    const headers = new Set<string>();
    for (const { name, text } of SOURCES) {
      for (const m of text.matchAll(/headers\.get\(\s*['"]([^'"]+)['"]\s*\)/g))
        headers.add(m[1] as string);
      expect(text.replace(/`request\.cf`[^\n]*/g, ''), name).not.toMatch(/\.cf\b|\bcf\s*:/);
      expect(text, name).not.toMatch(
        /user-agent|x-forwarded|x-real-ip|cf-ipcountry|referer|cookie/i,
      );
    }
    expect([...headers].sort()).toEqual([
      'cf-connecting-ip',
      'content-length',
      'content-type',
      'origin',
    ]);
  });

  it('makes no outgoing request and sets no cookie', () => {
    for (const { name, text } of SOURCES) {
      expect(text, name).not.toMatch(
        /\bfetch\((?!request: Request)|set-cookie|WebSocket|connect\(/,
      );
    }
  });

  it('ships switched off, with platform logging off and no real database named', () => {
    const config = read('../wrangler.jsonc').replace(/^\s*\/\/.*$/gm, '');
    const parsed = JSON.parse(config) as {
      vars: Record<string, string>;
      observability: {
        enabled: boolean;
        logs: { enabled: boolean; invocation_logs: boolean };
        traces: { enabled: boolean };
      };
      logpush: boolean;
      d1_databases: { database_id: string }[];
      routes?: unknown;
      tail_consumers?: unknown;
    };
    expect(parsed.vars).toEqual({
      ACCEPTING: 'false',
      PILOT_AREAS: '',
      ALLOWED_ORIGIN: 'https://achultman.github.io',
    });
    expect(parsed.observability).toEqual({
      enabled: false,
      logs: { enabled: false, invocation_logs: false },
      traces: { enabled: false },
    });
    expect(parsed.logpush).toBe(false);
    expect(parsed.tail_consumers).toBeUndefined();
    expect(parsed.routes).toBeUndefined();
    expect(parsed.d1_databases[0]?.database_id).toBe('00000000-0000-0000-0000-000000000000');
  });
});
