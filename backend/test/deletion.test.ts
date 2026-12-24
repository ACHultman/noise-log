import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AREA_MIN } from '../../src/core/crowd/aggregate.ts';
import { newSecret, monthPseudonym } from '../../src/core/crowd/pseudonym.ts';
import { DELETION_FORMAT, expiryDay } from '../../src/core/crowd/record.ts';
import { runDaily } from '../src/app.ts';
import {
  Device,
  at,
  crowd,
  local,
  post,
  publishedCells,
  quarterAtNight,
  record,
  rowCount,
  send,
  type Local,
} from './harness.ts';

const NOW = at('2026-11-18');
const deletion = (items: { pseudonym: string; rids?: string[] }[]): unknown => ({
  format: DELETION_FORMAT,
  version: 1,
  items,
});

describe('deletion without an account', () => {
  let l: Local;
  beforeEach(async () => {
    l = await local();
  });
  afterEach(() => l.close());

  it('deletes everything under a pseudonym, and only that', async () => {
    const mine = new Device();
    const theirs = new Device();
    await send(
      l,
      post(
        '/v1/contributions',
        await mine.submission('2026-11', 'Kitsilano', [record(), record(), record()]),
        { ip: mine.ip },
      ),
      NOW,
    );
    await send(
      l,
      post(
        '/v1/contributions',
        await theirs.submission('2026-11', 'Kitsilano', [record(), record()]),
        { ip: theirs.ip },
      ),
      NOW,
    );
    const result = await send(
      l,
      post('/v1/delete', deletion([{ pseudonym: await mine.pseudonym('2026-11') }])),
      NOW,
    );
    expect(result.body).toEqual({ deleted: 3 });
    expect(await rowCount(l.db)).toBe(2);
    // Asking again is harmless and says nothing was there.
    expect(
      (
        await send(
          l,
          post('/v1/delete', deletion([{ pseudonym: await mine.pseudonym('2026-11') }])),
          NOW,
        )
      ).body,
    ).toEqual({ deleted: 0 });
  });

  it('deletes single records by their handles, only with the pseudonym they were sent under', async () => {
    const mine = new Device();
    const theirs = new Device();
    const records = [record(), record(), record()];
    await send(
      l,
      post('/v1/contributions', await mine.submission('2026-11', 'Kitsilano', records), {
        ip: mine.ip,
      }),
      NOW,
    );
    await send(
      l,
      post('/v1/contributions', await theirs.submission('2026-11', 'Kitsilano'), { ip: theirs.ip }),
      NOW,
    );
    const rid = (records[1] as { rid: string }).rid;
    // Someone who saw a record handle but has another pseudonym cannot use it.
    expect(
      (
        await send(
          l,
          post(
            '/v1/delete',
            deletion([{ pseudonym: await theirs.pseudonym('2026-11'), rids: [rid] }]),
          ),
          NOW,
        )
      ).body,
    ).toEqual({ deleted: 0 });
    expect(
      (
        await send(
          l,
          post(
            '/v1/delete',
            deletion([{ pseudonym: await mine.pseudonym('2026-11'), rids: [rid] }]),
          ),
          NOW,
        )
      ).body,
    ).toEqual({ deleted: 1 });
    expect(await rowCount(l.db)).toBe(3);
  });

  it('works across months in one request, when collection is off, and for an area no longer open', async () => {
    const device = new Device();
    await send(
      l,
      post('/v1/contributions', await device.submission('2026-10', 'Kitsilano'), { ip: device.ip }),
      at('2026-10-20'),
    );
    await send(
      l,
      post('/v1/contributions', await device.submission('2026-11', 'Kitsilano'), { ip: device.ip }),
      NOW,
    );
    expect(await rowCount(l.db)).toBe(2);
    const off = { ...l, env: { ...l.env, ACCEPTING: 'false', PILOT_AREAS: '' } };
    const result = await send(
      off,
      post(
        '/v1/delete',
        deletion([
          { pseudonym: await device.pseudonym('2026-10') },
          { pseudonym: await device.pseudonym('2026-11') },
        ]),
      ),
      at('2027-01-05'),
    );
    expect(result.body).toEqual({ deleted: 2 });
    expect(await rowCount(l.db)).toBe(0);
  });

  it('refuses malformed requests and guesses delete nothing', async () => {
    const device = new Device();
    await send(
      l,
      post('/v1/contributions', await device.submission('2026-11', 'Kitsilano'), { ip: device.ip }),
      NOW,
    );
    for (const bad of [
      {},
      deletion([]),
      deletion([{ pseudonym: 'short' }]),
      { ...(deletion([{ pseudonym: await device.pseudonym('2026-11') }]) as object), all: true },
      deletion([{ pseudonym: await device.pseudonym('2026-11'), rids: [] }]),
      deletion([{ pseudonym: '%'.repeat(43) }]),
    ])
      expect((await send(l, post('/v1/delete', bad), NOW)).status).toBe(400);
    for (let i = 0; i < 40; i++) {
      const guess = await monthPseudonym(newSecret(), '2026-11');
      expect(
        (await send(l, post('/v1/delete', deletion([{ pseudonym: guess }])), NOW)).body,
      ).toEqual({ deleted: 0 });
    }
    expect(
      (
        await send(
          l,
          post('/v1/delete', deletion([{ pseudonym: await device.pseudonym('2026-11') }]), {
            origin: 'https://evil.example',
          }),
          NOW,
        )
      ).status,
    ).toBe(403);
    expect(await rowCount(l.db)).toBe(1);
  });

  it('a deletion after publication withdraws a figure that no longer has enough behind it', async () => {
    const devices = await crowd(
      l,
      '2026-10',
      'Kitsilano',
      AREA_MIN,
      at('2026-10-20'),
      quarterAtNight,
    );
    await runDaily(l.env, at('2026-11-08'));
    expect((await publishedCells(l, NOW)).months[0]?.areas.Kitsilano?.contributors).toBe('20-49');
    const leaver = devices[0] as Device;
    await send(
      l,
      post('/v1/delete', deletion([{ pseudonym: await leaver.pseudonym('2026-10') }])),
      at('2026-11-20'),
    );
    // Until the next daily run the old figure stands; after it, the area is below the minimum and gone.
    expect((await publishedCells(l, at('2026-11-20'))).months).toHaveLength(1);
    await runDaily(l.env, at('2026-11-21'));
    expect((await publishedCells(l, at('2026-11-21'))).months).toEqual([]);
  });

  it('a lost secret: the records cannot be picked out, and go by themselves when retention ends', async () => {
    await crowd(l, '2026-10', 'Kitsilano', AREA_MIN, at('2026-10-20'), quarterAtNight);
    await runDaily(l.env, at('2026-11-08'));
    expect(expiryDay('2026-10')).toBe('2027-01-30');
    await runDaily(l.env, at('2027-01-29'));
    expect(await rowCount(l.db)).toBe(AREA_MIN * 4);
    const report = await runDaily(l.env, at('2027-01-30'));
    expect(report.expiredRecords).toBe(AREA_MIN * 4);
    expect(await rowCount(l.db)).toBe(0);
    // What was published stays: ranges and rounded shares, with nothing left to trace them to.
    expect(
      (await publishedCells(l, at('2027-02-01'))).months[0]?.areas.Kitsilano?.contributors,
    ).toBe('20-49');
    await runDaily(l.env, at('2027-03-01'));
    expect((await publishedCells(l, at('2027-03-01'))).months).toHaveLength(1);
  });
});
