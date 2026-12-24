import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { VANCOUVER_LOCAL_AREAS } from '../../src/core/contribution.ts';
import { DAY_PARTS, DAY_TYPES, LENGTHS, LIMITS } from '../../src/core/crowd/record.ts';
import { CATEGORIES } from '../../src/core/model.ts';
import { MIGRATION, local, rowCount, type Local } from './harness.ts';

const H = (c: string): string => c.repeat(64);
const GOOD = {
  rid_hash: H('a'),
  pseudonym_hash: H('b'),
  month: '2026-11',
  area: 'Kitsilano',
  day_type: 'weekday',
  day_part: 'night',
  category: 'music',
  length: 'over-1-h',
  measured: 1,
};

describe('the schema is the second lock', () => {
  let l: Local;
  beforeAll(async () => {
    l = await local();
  });
  afterAll(() => l.close());

  const insert = async (row: Record<string, unknown>): Promise<string | null> => {
    const keys = Object.keys(row);
    try {
      await l.db
        .prepare(
          `INSERT INTO contributions (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`,
        )
        .bind(...Object.values(row))
        .run();
      return null;
    } catch (error) {
      return String(error);
    }
  };

  it('has exactly four tables, and the columns the design names', async () => {
    const tables = await l.db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name NOT LIKE 'd1_%' ORDER BY name",
      )
      .all<{ name: string }>();
    expect(tables.results.map((t) => t.name)).toEqual([
      'contributions',
      'counters',
      'published',
      'salts',
    ]);
    const columns = async (table: string): Promise<string[]> =>
      (
        await l.db.prepare(`SELECT name FROM pragma_table_info('${table}')`).all<{ name: string }>()
      ).results.map((c) => c.name);
    expect(await columns('contributions')).toEqual(Object.keys(GOOD));
    expect(await columns('counters')).toEqual(['key', 'day', 'n']);
    expect(await columns('salts')).toEqual(['day', 'salt']);
    expect(await columns('published')).toEqual(['month', 'area', 'cell']);
  });

  it('has no column that could hold an address, an agent, a time or text', () => {
    for (const word of [
      'ip',
      'addr',
      'agent',
      'ua',
      'time',
      'created',
      'received',
      'note',
      'text',
      'lat',
      'lon',
      'hour',
      'date',
      'level',
      'db',
    ])
      expect(MIGRATION, word).not.toMatch(
        new RegExp(`^\\s+\\w*${word}\\w*\\s+(TEXT|INTEGER|REAL|BLOB)`, 'im'),
      );
  });

  it('lists the same areas, kinds, parts and lengths as the code', () => {
    const list = (column: string): string[] => {
      const match = new RegExp(
        `${column} TEXT NOT NULL CHECK \\(${column} IN \\(([^)]*)\\)\\)`,
      ).exec(MIGRATION);
      return [...(match?.[1] ?? '').matchAll(/'([^']*)'/g)].map((m) => m[1] as string);
    };
    expect(list('area')).toEqual([...VANCOUVER_LOCAL_AREAS]);
    expect(list('category')).toEqual([...CATEGORIES]);
    expect(list('day_part')).toEqual([...DAY_PARTS]);
    expect(list('day_type')).toEqual([...DAY_TYPES]);
    expect(list('length')).toEqual([...LENGTHS]);
    expect(MIGRATION).toContain(`>= ${LIMITS.perMonth}`);
  });

  it('accepts a well-formed row and refuses every malformed one', async () => {
    expect(await insert(GOOD)).toBeNull();
    const bad: Record<string, unknown>[] = [
      { rid_hash: 'A'.repeat(64) },
      { rid_hash: 'a'.repeat(63) },
      { rid_hash: `${'a'.repeat(63)}g` },
      { pseudonym_hash: 'not a hash' },
      { pseudonym_hash: null },
      { month: '2026-13' },
      { month: '2026-00' },
      { month: '2026-11-05' },
      { month: '1999-11' },
      { area: '1234 Example St' },
      { area: 'kitsilano' },
      { day_type: 'tuesday' },
      { day_part: '23:15' },
      { category: 'the neighbours upstairs' },
      { length: '7 minutes' },
      { measured: 2 },
      { measured: 'yes' },
    ];
    for (const [i, patch] of bad.entries()) {
      const error = await insert({
        ...GOOD,
        rid_hash: H('c').slice(0, 62) + String(i).padStart(2, '0'),
        ...patch,
      });
      expect(error, JSON.stringify(patch)).toMatch(
        /constraint|CHECK|NOT NULL|datatype|cannot store/i,
      );
    }
    expect(await rowCount(l.db)).toBe(1);
  });

  it('binds a pseudonym to one area and one month', async () => {
    expect(await insert({ ...GOOD, rid_hash: H('d'), area: 'Downtown' })).toMatch(/bound/);
    expect(await insert({ ...GOOD, rid_hash: H('d'), month: '2026-12' })).toMatch(/bound/);
    expect(await insert({ ...GOOD, rid_hash: H('d') })).toBeNull();
  });

  it('refuses a change to a stored row', async () => {
    await expect(l.db.prepare("UPDATE contributions SET area = 'Downtown'").run()).rejects.toThrow(
      /immutable/,
    );
  });

  it('stops one pseudonym at the monthly limit', async () => {
    const pseudonym = H('e');
    for (let i = 0; i < LIMITS.perMonth; i++) {
      expect(
        await insert({
          ...GOOD,
          pseudonym_hash: pseudonym,
          rid_hash: H('f').slice(0, 60) + String(i).padStart(4, '0'),
        }),
      ).toBeNull();
    }
    expect(await insert({ ...GOOD, pseudonym_hash: pseudonym, rid_hash: H('9') })).toMatch(/limit/);
  });

  it('refuses a published row that is not JSON, and a salt of the wrong size', async () => {
    await expect(
      l.db
        .prepare("INSERT INTO published (month, area, cell) VALUES ('2026-11', 'Kitsilano', 'x')")
        .run(),
    ).rejects.toThrow();
    await expect(
      l.db.prepare("INSERT INTO salts (day, salt) VALUES ('2026-11-01', x'00')").run(),
    ).rejects.toThrow();
  });
});
