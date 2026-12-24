import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { LIMITS } from '../../src/core/crowd/record.ts';
import { POLICY, networkPrefix, runDaily } from '../src/app.ts';
import { Device, at, local, post, record, rowCount, send, type Local } from './harness.ts';

const NOW = at('2026-11-18');
const many = (n: number): ReturnType<typeof record>[] => Array.from({ length: n }, () => record());

describe('network prefixes', () => {
  it('keeps 24 bits of IPv4 and 48 of IPv6, and nothing of anything else', () => {
    expect(networkPrefix('203.0.113.77')).toBe('4:203.0.113');
    expect(networkPrefix('203.0.113.1')).toBe('4:203.0.113');
    expect(networkPrefix('::ffff:203.0.113.9')).toBe('4:203.0.113');
    expect(networkPrefix('2001:db8:abcd:12:3456:789a:bcde:f012')).toBe('6:2001:0db8:abcd');
    expect(networkPrefix('2001:db8:abcd::1')).toBe('6:2001:0db8:abcd');
    expect(networkPrefix('2001:DB8:ABCD:ffff::')).toBe('6:2001:0db8:abcd');
    expect(networkPrefix('::1')).toBe('6:0000:0000:0000');
    for (const bad of [
      '',
      'unknown',
      '999.1.1.1',
      '1.2.3',
      '1.2.3.4.5',
      'fe80::1::2',
      'hello:world',
      '1:2:3:4:5:6:7:8:9',
      "1.2.3.4' OR 1=1",
    ])
      expect(networkPrefix(bad), bad).toBeNull();
  });
});

describe('limits', () => {
  let l: Local;
  beforeEach(async () => {
    l = await local();
  });
  afterEach(() => l.close());

  it('one pseudonym: 20 records a day, 60 a month, and a refused batch stores nothing', async () => {
    const device = new Device();
    const submit = async (n: number, day: string): Promise<[number, unknown]> => {
      const r = await send(
        l,
        post('/v1/contributions', await device.submission('2026-11', 'Kitsilano', many(n)), {
          ip: device.ip,
        }),
        at(day),
      );
      return [r.status, r.body['error'] ?? r.body['accepted']];
    };
    expect(await submit(LIMITS.batch, '2026-11-18')).toEqual([200, 20]);
    expect(await submit(1, '2026-11-18')).toEqual([429, 'day-limit']);
    expect(await rowCount(l.db)).toBe(20);
    expect(await submit(20, '2026-11-19')).toEqual([200, 20]);
    expect(await submit(15, '2026-11-20')).toEqual([200, 15]);
    expect(await submit(6, '2026-11-21')).toEqual([429, 'month-limit']);
    expect(await submit(5, '2026-11-21')).toEqual([200, 5]);
    expect(await submit(1, '2026-11-22')).toEqual([429, 'month-limit']);
    expect(await rowCount(l.db)).toBe(LIMITS.perMonth);
  });

  it('one pseudonym is one area', async () => {
    const device = new Device();
    expect(
      (
        await send(
          l,
          post('/v1/contributions', await device.submission('2026-11', 'Kitsilano'), {
            ip: device.ip,
          }),
          NOW,
        )
      ).status,
    ).toBe(200);
    const other = await send(
      l,
      post('/v1/contributions', await device.submission('2026-11', 'Mount Pleasant'), {
        ip: device.ip,
      }),
      NOW,
    );
    expect([other.status, other.body['error']]).toEqual([409, 'pseudonym-bound']);
    expect(await rowCount(l.db)).toBe(1);
  });

  it('one network: five new pseudonyms a day and eight a month, whatever the last byte of the address', async () => {
    const outcomes: number[] = [];
    for (let i = 0; i < 9; i++) {
      const device = new Device();
      outcomes.push(
        (
          await send(
            l,
            post('/v1/contributions', await device.submission('2026-11', 'Kitsilano'), {
              ip: `198.51.100.${10 + i}`,
            }),
            NOW,
          )
        ).status,
      );
    }
    expect(outcomes).toEqual([200, 200, 200, 200, 200, 429, 429, 429, 429]);
    expect(await rowCount(l.db)).toBe(POLICY.networkNewPerDay);
    // The same holds across one IPv6 /48.
    const v6: number[] = [];
    for (let i = 0; i < 7; i++) {
      const device = new Device();
      v6.push(
        (
          await send(
            l,
            post('/v1/contributions', await device.submission('2026-11', 'Kitsilano'), {
              ip: `2001:db8:77:${i.toString(16)}::1`,
            }),
            NOW,
          )
        ).status,
      );
    }
    expect(v6).toEqual([200, 200, 200, 200, 200, 429, 429]);
    // Tomorrow the network may bring more, up to eight in the month. Then it waits for the next month.
    const later: number[] = [];
    for (let i = 0; i < 5; i++) {
      const next = new Device();
      later.push(
        (
          await send(
            l,
            post('/v1/contributions', await next.submission('2026-11', 'Kitsilano'), {
              ip: '198.51.100.200',
            }),
            at('2026-11-19'),
          )
        ).status,
      );
    }
    expect(later).toEqual([200, 200, 200, 429, 429]);
    expect(POLICY.networkNewPerMonth).toBe(8);
    const nextMonth = new Device();
    expect(
      (
        await send(
          l,
          post('/v1/contributions', await nextMonth.submission('2026-12', 'Kitsilano'), {
            ip: '198.51.100.201',
          }),
          at('2026-12-08'),
        )
      ).status,
    ).toBe(200);
  });

  it('one network: sixty writing requests a day', async () => {
    const device = new Device();
    const submission = await device.submission('2026-11', 'Kitsilano');
    let last = 0;
    for (let i = 0; i < POLICY.networkRequestsPerDay + 1; i++)
      last = (await send(l, post('/v1/contributions', submission, { ip: '192.0.2.5' }), NOW))
        .status;
    expect(last).toBe(429);
    expect(
      (
        await send(
          l,
          post(
            '/v1/delete',
            {
              format: 'noise-log-crowd-deletion',
              version: 1,
              items: [{ pseudonym: submission.pseudonym }],
            },
            { ip: '192.0.2.99' },
          ),
          NOW,
        )
      ).status,
    ).toBe(429);
    expect(await rowCount(l.db)).toBe(1);
  });

  it('a request with no usable address shares one bucket with every other such request', async () => {
    const outcomes: number[] = [];
    for (let i = 0; i < 7; i++) {
      const device = new Device();
      outcomes.push(
        (
          await send(
            l,
            post('/v1/contributions', await device.submission('2026-11', 'Kitsilano'), {
              ip: 'not-an-address',
            }),
            NOW,
          )
        ).status,
      );
    }
    expect(outcomes.filter((s) => s === 200)).toHaveLength(POLICY.networkNewPerDay);
  });

  it('the whole service: two hundred new pseudonyms a day, then closed until tomorrow', async () => {
    let accepted = 0;
    let closed = 0;
    for (let i = 0; i < POLICY.globalNewPerDay + 10; i++) {
      const device = new Device();
      const r = await send(
        l,
        post('/v1/contributions', await device.submission('2026-11', 'Kitsilano'), {
          ip: device.ip,
        }),
        NOW,
      );
      if (r.status === 200) accepted++;
      else if (r.body['error'] === 'closed-today') closed++;
    }
    expect([accepted, closed]).toEqual([POLICY.globalNewPerDay, 10]);
    const tomorrow = new Device();
    expect(
      (
        await send(
          l,
          post('/v1/contributions', await tomorrow.submission('2026-11', 'Kitsilano'), {
            ip: tomorrow.ip,
          }),
          at('2026-11-19'),
        )
      ).status,
    ).toBe(200);
  });

  it('counters and salts are gone two days later, bar the one kept for the month', async () => {
    const device = new Device();
    await send(
      l,
      post('/v1/contributions', await device.submission('2026-11', 'Kitsilano'), { ip: device.ip }),
      NOW,
    );
    expect(await rowCount(l.db, 'counters')).toBeGreaterThan(0);
    expect(await rowCount(l.db, 'salts')).toBe(2);
    await runDaily(l.env, at('2026-11-20'));
    // Only the month-long count of new contributors per network is left, with its salt.
    expect(await rowCount(l.db, 'counters')).toBe(1);
    expect(await rowCount(l.db, 'salts')).toBe(1);
    await runDaily(l.env, at('2026-12-02'));
    expect(await rowCount(l.db, 'counters')).toBe(0);
    expect(await rowCount(l.db, 'salts')).toBe(0);
    expect(await rowCount(l.db)).toBe(1);
  });
});
