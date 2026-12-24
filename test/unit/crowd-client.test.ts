import { describe, expect, it } from 'vitest';

import { ApiError, createApi } from '../../src/app/crowd/api.ts';
import {
  candidates,
  deletionsFor,
  newState,
  plan,
  readState,
  type SharedRecord,
} from '../../src/app/crowd/share.ts';
import { LIMITS, parseDeletion, parseSubmission } from '../../src/core/crowd/record.ts';
import { incident } from './fixtures.ts';

const ORIGIN = 'https://crowd.example';

function recorder(answer: (url: string, init: RequestInit) => Response | Error): {
  calls: { url: string; init: RequestInit }[];
  fetch: typeof fetch;
} {
  const calls: { url: string; init: RequestInit }[] = [];
  return {
    calls,
    fetch: ((url: string, init: RequestInit = {}) => {
      calls.push({ url, init });
      const result = answer(url, init);
      return result instanceof Error ? Promise.reject(result) : Promise.resolve(result);
    }) as typeof fetch,
  };
}
const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('the one module that can talk to a backend', () => {
  it('sends no cookies, credentials or referrer, follows no redirect, and adds no query', async () => {
    const r = recorder(() => json({ accepted: 1, duplicates: 0 }));
    const api = createApi(ORIGIN, r.fetch);
    const body = {
      format: 'noise-log-crowd-submission' as const,
      version: 1 as const,
      month: '2026-03',
      area: 'Mount Pleasant' as const,
      pseudonym: 'A'.repeat(43),
      records: [],
    };
    await api.submit(body);
    const call = r.calls[0];
    expect(call?.url).toBe(`${ORIGIN}/v1/contributions`);
    expect(call?.init).toMatchObject({
      method: 'POST',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
      cache: 'no-store',
      headers: { 'content-type': 'application/json' },
    });
    // The body is the submission and nothing wrapped around it.
    expect(JSON.parse(call?.init.body as string)).toEqual(body);
  });

  it('turns every failure into one short word and never shows a backend\u2019s own text', async () => {
    const cases: [Response | Error, string][] = [
      [new TypeError('Failed to fetch'), 'network'],
      [new Response('<html>502</html>', { status: 502 }), 'bad-response'],
      [json({ error: 'closed-today' }, 429), 'closed-today'],
      [json({ error: '<script>alert(1)</script>' }, 400), 'bad-response'],
      [json({ accepted: 'many' }), 'bad-response'],
      [json({ accepted: -1, duplicates: 0 }), 'bad-response'],
    ];
    for (const [answer, code] of cases) {
      const api = createApi(ORIGIN, recorder(() => answer).fetch);
      const error = await api
        .submit({
          format: 'noise-log-crowd-submission',
          version: 1,
          month: '2026-03',
          area: 'Mount Pleasant',
          pseudonym: 'A'.repeat(43),
          records: [],
        })
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ApiError);
      expect((error as ApiError).code).toBe(code);
    }
  });

  it('keeps only known area names from a status, and refuses a malformed one', async () => {
    const good = createApi(
      ORIGIN,
      recorder(() =>
        json({
          accepting: true,
          pilotAreas: ['Kitsilano', 'Atlantis', 7],
          openMonths: ['2026-03'],
        }),
      ).fetch,
    );
    expect(await good.status()).toEqual({
      accepting: true,
      pilotAreas: ['Kitsilano'],
      openMonths: ['2026-03'],
    });
    const bad = createApi(
      ORIGIN,
      recorder(() => json({ accepting: 'yes', pilotAreas: [], openMonths: [] })).fetch,
    );
    await expect(bad.status()).rejects.toBeInstanceOf(ApiError);
  });
});

describe('the bookkeeping behind the sharing screen', () => {
  const entries = [
    incident('2026-03-02', '06:02', 7),
    incident('2026-03-03', '23:10', 80, { category: 'music' }),
    incident('2026-02-27', '21:00', 3),
    incident('2026-04-01', '12:00', 30),
  ];

  it('offers only entries from an open month, and says why the rest cannot be sent', () => {
    const state = newState(1);
    const list = candidates(entries, [], null, state, 'Mount Pleasant', ['2026-03']);
    expect(list.map((c) => c.unavailable)).toEqual([null, null, 'month-closed', 'month-closed']);
  });

  it('plans requests the backend\u2019s parser accepts, with a fresh id per record and nothing from the entry', async () => {
    const state = newState(1);
    const list = candidates(entries, [], null, state, 'Mount Pleasant', ['2026-03', '2026-04']);
    const planned = await plan(state, 'Mount Pleasant', list);
    // One request per month, each under its own pseudonym.
    expect(planned.map((p) => p.submission.month).sort()).toEqual(['2026-03', '2026-04']);
    expect(planned[0]?.submission.pseudonym).not.toBe(planned[1]?.submission.pseudonym);
    for (const p of planned) {
      expect(parseSubmission(JSON.parse(JSON.stringify(p.submission))).ok).toBe(true);
      const text = JSON.stringify(p.submission);
      expect(text).not.toContain(state.secret);
      for (const entry of entries) expect(text).not.toContain(entry.id);
    }
    // Planning twice gives different record ids: nothing about an entry is stable across sends.
    const again = await plan(state, 'Mount Pleasant', list);
    expect(again[0]?.submission.records[0]?.rid).not.toBe(planned[0]?.submission.records[0]?.rid);
  });

  it('splits a long month into batches, and stops offering at the monthly limit', async () => {
    const many = Array.from({ length: 45 }, (_, i) =>
      incident(`2026-03-${String((i % 28) + 1).padStart(2, '0')}`, '10:00', 5),
    );
    const state = newState(1);
    const list = candidates(many, [], null, state, 'Kitsilano', ['2026-03']);
    const planned = await plan(state, 'Kitsilano', list);
    expect(planned.map((p) => p.submission.records.length)).toEqual([20, 20, 5]);

    const full: SharedRecord[] = Array.from({ length: LIMITS.perMonth }, (_, i) => ({
      rid: String(i).padStart(22, 'r'),
      incidentId: `gone-${i}`,
      month: '2026-03',
      area: 'Kitsilano',
      record: {
        dayType: 'weekday',
        dayPart: 'night',
        category: 'music',
        length: 'under-5-min',
        measured: true,
      },
    }));
    const after = candidates(many, [], null, { ...state, shared: full }, 'Kitsilano', ['2026-03']);
    expect(new Set(after.map((c) => c.unavailable))).toEqual(new Set(['month-full']));
    // A month already shared for one area cannot be shared for another.
    const other = candidates(many, [], null, { ...state, shared: full.slice(0, 1) }, 'Downtown', [
      '2026-03',
    ]);
    expect(new Set(other.map((c) => c.unavailable))).toEqual(new Set(['other-area']));
  });

  it('asks to delete by pseudonym, and asks nothing for records the backend has already expired', async () => {
    const state = newState(1);
    const shared: SharedRecord[] = ['2026-03', '2026-03', '2026-04'].map((month, i) => ({
      rid: String(i).padStart(22, 'r'),
      incidentId: `e${i}`,
      month,
      area: 'Kitsilano',
      record: {
        dayType: 'weekday',
        dayPart: 'night',
        category: 'music',
        length: 'under-5-min',
        measured: true,
      },
    }));
    const held = { ...state, shared };
    const during = new Date('2026-04-20T20:00:00Z');
    const one = await deletionsFor(held, during, shared.slice(0, 1));
    expect(one).toHaveLength(1);
    expect(parseDeletion(JSON.parse(JSON.stringify(one[0]))).ok).toBe(true);
    expect(one[0]?.items).toHaveLength(1);
    expect(one[0]?.items[0]?.rids).toEqual([shared[0]?.rid]);
    const all = await deletionsFor(held, during);
    expect(all[0]?.items).toHaveLength(2);
    expect(all[0]?.items.every((item) => item.rids === undefined)).toBe(true);
    // 30 June: March has expired, April has not.
    const later = await deletionsFor(held, new Date('2026-06-30T20:00:00Z'));
    expect(later[0]?.items).toHaveLength(1);
    expect(await deletionsFor(held, new Date('2027-01-01T20:00:00Z'))).toEqual([]);
  });

  it('does not accept a stored state it does not recognise', () => {
    expect(readState(null)).toBeNull();
    expect(readState({ version: 2, secret: 'x', shared: [], consent: 1 })).toBeNull();
    expect(readState({ version: 1, shared: [], consent: 1 })).toBeNull();
    expect(readState(newState(1))).not.toBeNull();
  });
});
