import { describe, expect, it } from 'vitest';

import { VANCOUVER_LOCAL_AREAS, toContribution } from '../../src/core/contribution.ts';
import {
  AREA_MIN,
  CELLS_FORMAT,
  K,
  aggregateArea,
  contributorRange,
  median,
  parseCellsDocument,
  shares,
  suppress,
  type Row,
} from '../../src/core/crowd/aggregate.ts';
import {
  fromBase64Url,
  monthPseudonym,
  newRid,
  newSecret,
  storedHash,
  toBase64Url,
} from '../../src/core/crowd/pseudonym.ts';
import {
  DELETION_FORMAT,
  LIMITS,
  PSEUDONYM_PATTERN,
  RID_PATTERN,
  SUBMISSION_FORMAT,
  dayPart,
  dayType,
  expiryDay,
  isClosed,
  openMonths,
  parseDeletion,
  parseSubmission,
  reduce,
  vancouverDay,
} from '../../src/core/crowd/record.ts';
import { DEMO_CELLS } from '../../src/app/crowd/demo-cells.ts';
import { incident } from './fixtures.ts';

const PSEUDONYM = 'A'.repeat(43);
const record = (rid: string): Record<string, unknown> => ({
  rid,
  dayType: 'weekday',
  dayPart: 'night',
  category: 'music',
  length: '5-to-60-min',
  measured: true,
});
const submission = (patch: Record<string, unknown> = {}): Record<string, unknown> => ({
  format: SUBMISSION_FORMAT,
  version: 1,
  month: '2026-03',
  area: 'Mount Pleasant',
  pseudonym: PSEUDONYM,
  records: [record('r'.repeat(22))],
  ...patch,
});

describe('the crowd record', () => {
  it('keeps the part of the day and drops the hour, with night as the bylaw-style 10 pm to 7 am', () => {
    expect([21, 22, 23, 0, 6, 7, 11, 12, 17, 18].map(dayPart)).toEqual([
      'evening',
      'night',
      'night',
      'night',
      'night',
      'morning',
      'morning',
      'afternoon',
      'afternoon',
      'evening',
    ]);
    expect([0, 1, 5, 6].map(dayType)).toEqual(['weekend', 'weekday', 'weekday', 'weekend']);
  });

  it('is cut down from an entry to six coarse facts and a month', () => {
    const entry = incident('2026-03-03', '23:10', 80, {
      category: 'music',
      note: 'The same bass as last week, from unit 304.',
      sourceDescription: 'unit 304',
    });
    const reduced = reduce(
      toContribution(entry, [], null, { scheme: 'vancouver-local-area', id: 'Mount Pleasant' }),
    );
    expect(reduced).toEqual({
      month: '2026-03',
      dayType: 'weekday',
      dayPart: 'night',
      category: 'music',
      length: 'over-1-h',
      measured: true,
    });
    const text = JSON.stringify(reduced);
    for (const never of ['304', 'bass', '23', '03-03', 'leq', 'Chrome'])
      expect(text).not.toContain(never);
  });

  it('accepts exactly the documented shape', () => {
    expect(parseSubmission(submission()).ok).toBe(true);
    const bad: unknown[] = [
      null,
      [],
      'text',
      submission({ extra: 1 }),
      submission({ version: 2 }),
      submission({ format: 'noise-log-contribution' }),
      submission({ month: '2026-13' }),
      submission({ month: '2026-03-02' }),
      submission({ area: 'Burnaby' }),
      submission({ area: 'mount pleasant' }),
      submission({ pseudonym: 'A'.repeat(42) }),
      submission({ pseudonym: `${'A'.repeat(42)}=` }),
      submission({ records: [] }),
      submission({ records: 'x' }),
      submission({ records: [record('r'.repeat(22)), record('r'.repeat(22))] }),
      submission({ records: [{ ...record('r'.repeat(22)), note: 'hello' }] }),
      submission({ records: [{ ...record('r'.repeat(22)), hour: 23 }] }),
      submission({ records: [{ ...record('r'.repeat(22)), level: 20 }] }),
      submission({ records: [{ ...record('r'.repeat(22)), measured: 'yes' }] }),
      submission({ records: [{ ...record('r'.repeat(22)), category: 'gunshots' }] }),
      submission({
        records: Array.from({ length: LIMITS.batch + 1 }, (_, i) =>
          record(String(i).padStart(22, 'r')),
        ),
      }),
    ];
    for (const value of bad) expect(parseSubmission(value).ok, JSON.stringify(value)).toBe(false);
    // A missing field is not filled in.
    for (const key of Object.keys(submission())) {
      const without = submission();
      Reflect.deleteProperty(without, key);
      expect(parseSubmission(without).ok, key).toBe(false);
    }
  });

  it('accepts a deletion by pseudonym, with or without record ids, and nothing else', () => {
    const ok = { format: DELETION_FORMAT, version: 1, items: [{ pseudonym: PSEUDONYM }] };
    expect(parseDeletion(ok).ok).toBe(true);
    expect(
      parseDeletion({ ...ok, items: [{ pseudonym: PSEUDONYM, rids: ['r'.repeat(22)] }] }).ok,
    ).toBe(true);
    for (const bad of [
      { ...ok, items: [] },
      { ...ok, items: [{ pseudonym: PSEUDONYM, rids: [] }] },
      { ...ok, items: [{ pseudonym: PSEUDONYM, all: true }] },
      { ...ok, items: [{ pseudonym: 'short' }] },
      { ...ok, reason: 'x' },
      {
        ...ok,
        items: Array.from({ length: LIMITS.deletionItems + 1 }, () => ({ pseudonym: PSEUDONYM })),
      },
    ])
      expect(parseDeletion(bad).ok, JSON.stringify(bad)).toBe(false);
  });

  it('opens and closes months on Vancouver time', () => {
    // 07:30 UTC on 1 April is still 31 March in Vancouver.
    expect(vancouverDay(new Date('2026-04-01T06:30:00Z'))).toBe('2026-03-31');
    expect(openMonths(new Date('2026-04-01T06:30:00Z'))).toEqual(['2026-03']);
    expect(openMonths(new Date('2026-04-03T20:00:00Z'))).toEqual(['2026-04', '2026-03']);
    expect(openMonths(new Date('2026-04-08T06:59:00Z'))).toEqual(['2026-04', '2026-03']);
    expect(openMonths(new Date('2026-04-08T07:01:00Z'))).toEqual(['2026-04']);
    expect(openMonths(new Date('2027-01-02T20:00:00Z'))).toEqual(['2027-01', '2026-12']);
    expect(isClosed('2026-03', new Date('2026-04-07T20:00:00Z'))).toBe(false);
    expect(isClosed('2026-03', new Date('2026-04-08T20:00:00Z'))).toBe(true);
    expect(isClosed('2026-04', new Date('2026-04-08T20:00:00Z'))).toBe(false);
    // 90 days after 31 March is 29 June; the first day without the records is 30 June.
    expect(expiryDay('2026-03')).toBe('2026-06-30');
  });
});

describe('pseudonyms', () => {
  it('are derived from a secret that never leaves, one per month, unlinkable without it', async () => {
    const secret = newSecret();
    expect(fromBase64Url(secret)).toHaveLength(32);
    const march = await monthPseudonym(secret, '2026-03');
    const april = await monthPseudonym(secret, '2026-04');
    expect(march).toMatch(PSEUDONYM_PATTERN);
    expect(march).toBe(await monthPseudonym(secret, '2026-03'));
    expect(april).not.toBe(march);
    expect(await monthPseudonym(newSecret(), '2026-03')).not.toBe(march);
    expect(march).not.toContain(secret.slice(0, 8));
    expect(newRid()).toMatch(RID_PATTERN);
    expect(newRid()).not.toBe(newRid());
    // What the server keeps is a hash of the handle, so its database alone cannot delete anything.
    expect(await storedHash(march)).toMatch(/^[0-9a-f]{64}$/);
    expect(await storedHash(march)).not.toContain(march);
  });

  it('round-trips base64url', () => {
    const bytes = new Uint8Array([0, 255, 254, 63, 62, 1]);
    expect([...fromBase64Url(toBase64Url(bytes))]).toEqual([...bytes]);
    expect(toBase64Url(bytes)).not.toMatch(/[+/=]/);
  });
});

const row = (device: string, patch: Partial<Row> = {}): Row => ({
  device,
  dayType: 'weekday',
  dayPart: 'evening',
  category: 'music',
  length: '5-to-60-min',
  measured: true,
  ...patch,
});

describe('what is published', () => {
  it('is nothing at all below the area minimum', () => {
    const rows = Array.from({ length: AREA_MIN - 1 }, (_, i) => row(`d${i}`));
    expect(aggregateArea(rows, 30)).toBeNull();
    expect(aggregateArea([...rows, row('one-more')], 30)).not.toBeNull();
    // Many records from few people is still few people.
    expect(
      aggregateArea(
        Array.from({ length: 500 }, (_, i) => row(`d${i % 3}`)),
        30,
      ),
    ).toBeNull();
  });

  it('gives counts as ranges and never a figure with fewer than K contributors behind it', () => {
    expect([19, 20, 49, 50, 199, 200, 1000, 5000].map(contributorRange)).toEqual([
      'under 20',
      '20-49',
      '20-49',
      '50-99',
      '100-199',
      '200-499',
      '1000+',
      '1000+',
    ]);
    const rows = Array.from({ length: 30 }, (_, i) => row(`d${i}`));
    // Four contributors, one fewer than K, also have a night record.
    for (let i = 0; i < K - 1; i++) rows.push(row(`d${i}`, { dayPart: 'night' }));
    const cell = aggregateArea(rows, 28);
    expect(cell?.contributors).toBe('20-49');
    expect(cell?.dayPart.night).toBeNull();
    // "None" and "fewer than K" look the same, so an empty cell reveals nothing either.
    expect(cell?.dayPart.morning).toBeNull();
    expect(cell?.dayPart.evening).toBe(95);
    expect(cell?.perContributorWeek).toBe(0.5);
  });

  it('withholds a second figure when one alone could be worked out by subtraction', () => {
    const estimate = { a: 0.5, b: 0.3, c: 0.2 };
    expect(suppress(estimate, { a: 30, b: 12, c: 3 }, ['a', 'b', 'c'])).toEqual({
      a: 50,
      b: null,
      c: null,
    });
    expect(suppress(estimate, { a: 30, b: 12, c: 9 }, ['a', 'b', 'c'])).toEqual({
      a: 50,
      b: 30,
      c: 20,
    });
    // Two categories: withholding one means withholding both.
    expect(suppress({ x: 0.9, y: 0.1 }, { x: 40, y: 2 }, ['x', 'y'])).toEqual({ x: null, y: null });
  });

  it('counts each contributor once, so one busy device cannot own the figure', () => {
    const quiet = Array.from({ length: 20 }, () => ({ night: 1, day: 3 }));
    const loud = { night: 60, day: 0 };
    const keys = ['night', 'day'] as const;
    expect(shares([...quiet, loud], keys, 'pooled').night).toBeCloseTo(80 / 140, 5);
    const fair = shares([...quiet, loud], keys, 'device-mean').night;
    expect(fair).toBeCloseTo((20 * 0.25 + 1) / 21, 5);
    // The bound the proposal states: one among twenty moves a share by at most 1/21.
    expect(fair - 0.25).toBeLessThanOrEqual(1 / 21);
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
  });

  it('is read back strictly: the app does not trust a backend', () => {
    const cell = aggregateArea(
      Array.from({ length: 40 }, (_, i) => row(`d${i}`, { dayPart: i % 2 ? 'night' : 'evening' })),
      30,
    );
    const document = {
      format: CELLS_FORMAT,
      version: 1,
      synthetic: false,
      k: 5,
      areaMinimum: 20,
      pilotAreas: ['Mount Pleasant'],
      months: [{ month: '2026-03', areas: { 'Mount Pleasant': cell } }],
    };
    expect(parseCellsDocument(document, VANCOUVER_LOCAL_AREAS)).toEqual(document);
    const broken: unknown[] = [
      { ...document, months: [{ month: '2026-03', areas: { Narnia: cell } }] },
      { ...document, months: [{ month: 'March', areas: {} }] },
      { ...document, pilotAreas: ['<b>'] },
      {
        ...document,
        months: [{ month: '2026-03', areas: { 'Mount Pleasant': { ...cell, contributors: '7' } } }],
      },
      {
        ...document,
        months: [
          {
            month: '2026-03',
            areas: { 'Mount Pleasant': { ...cell, dayType: { weekday: 33, weekend: 67 } } },
          },
        ],
      },
      {
        ...document,
        months: [{ month: '2026-03', areas: { 'Mount Pleasant': { ...cell, html: '<img>' } } }],
      },
    ];
    for (const value of broken) expect(parseCellsDocument(value, VANCOUVER_LOCAL_AREAS)).toBeNull();
  });
});

describe('the demo figures bundled with the released app', () => {
  it('say they are synthetic, pass the same checks as real ones, and show withheld areas too', () => {
    expect(DEMO_CELLS.synthetic).toBe(true);
    const parsed = parseCellsDocument(DEMO_CELLS, VANCOUVER_LOCAL_AREAS);
    expect(parsed).toEqual(DEMO_CELLS);
    expect(DEMO_CELLS.months.length).toBeGreaterThan(1);
    for (const month of DEMO_CELLS.months) {
      const shown = Object.keys(month.areas).length;
      expect(shown).toBeGreaterThan(10);
      expect(shown).toBeLessThan(22);
    }
  });
});
