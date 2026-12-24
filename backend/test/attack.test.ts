import { writeFileSync } from 'node:fs';

import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AREA_MIN } from '../../src/core/crowd/aggregate.ts';
import { LIMITS } from '../../src/core/crowd/record.ts';
import { POLICY, runDaily } from '../src/app.ts';
import {
  Device,
  at,
  crowd,
  freshIp,
  local,
  post,
  publishedCells,
  quarterAtNight,
  record,
  rowCount,
  send,
  type Local,
} from './harness.ts';

/**
 * The abuse cases from docs/crowd-map-proposal.md, run against the real
 * ingestion path. Some are stopped. Some are only slowed, and the test says so
 * by asserting that the attack works: a limit that is known and written down
 * is better than one discovered later.
 *
 * Each case records what happened in backend/attack-results.json, which is checked in; CI fails if a run changes it; the table in
 * the proposal is copied from a run.
 */
const results: { attack: string; outcome: string; stopped: 'yes' | 'bounded' | 'no' }[] = [];
const note = (attack: string, stopped: 'yes' | 'bounded' | 'no', outcome: string): void => {
  results.push({ attack, outcome, stopped });
};

const OCTOBER = at('2026-10-20');
const AFTER_CLOSE = at('2026-11-08');
const nightMusic = (n: number): ReturnType<typeof record>[] =>
  Array.from({ length: n }, () =>
    record({ dayPart: 'night', category: 'music', dayType: 'weekend', length: 'over-1-h' }),
  );
const nightShare = async (l: Local): Promise<number | null | undefined> =>
  (await publishedCells(l, AFTER_CLOSE)).months[0]?.areas.Kitsilano?.dayPart.night;

describe('attacks', () => {
  let l: Local;
  beforeEach(async () => {
    l = await local();
  });
  afterEach(() => l.close());
  afterAll(() => {
    writeFileSync(
      new URL('../attack-results.json', import.meta.url).pathname,
      `${JSON.stringify(results, null, 2)}\n`,
    );
  });

  it('one aggrieved person, one phone, sending as much as it can', async () => {
    await crowd(l, '2026-10', 'Kitsilano', AREA_MIN, OCTOBER, quarterAtNight);
    const attacker = new Device();
    let stored = 0;
    let refused = 0;
    for (let day = 20; day <= 31; day++) {
      for (let batch = 0; batch < 3; batch++) {
        const r = await send(
          l,
          post(
            '/v1/contributions',
            await attacker.submission('2026-10', 'Kitsilano', nightMusic(LIMITS.batch)),
            { ip: attacker.ip },
          ),
          at(`2026-10-${day}`),
        );
        if (r.status === 200) stored += r.body['accepted'] as number;
        else refused++;
      }
    }
    expect(stored).toBe(LIMITS.perMonth);
    await runDaily(l.env, AFTER_CLOSE);
    const after = await nightShare(l);
    // Honest share is 25. One more contributor whose every record is at night: (20 x 0.25 + 1) / 21 = 28.6, shown as 30.
    expect(after).toBe(30);
    const cell = (await publishedCells(l, AFTER_CLOSE)).months[0]?.areas.Kitsilano;
    expect(cell?.perContributorWeek).toBe(1);
    note(
      'One device sends 720 records in 36 requests over 12 days',
      'bounded',
      `${stored} stored, ${refused} requests refused. Night share 25% -> ${after}% (bound 1/21 = 4.8 points before rounding). Reports per contributor unchanged at ${cell?.perContributorWeek} a week.`,
    );
  });

  it('one device reporting for every neighbourhood', async () => {
    const attacker = new Device();
    const statuses: number[] = [];
    for (const area of ['Kitsilano', 'Mount Pleasant', 'Downtown', 'West End'] as const)
      statuses.push(
        (
          await send(
            l,
            post('/v1/contributions', await attacker.submission('2026-10', area, nightMusic(2)), {
              ip: attacker.ip,
            }),
            OCTOBER,
          )
        ).status,
      );
    expect(statuses).toEqual([200, 409, 403, 403]);
    expect(await rowCount(l.db)).toBe(2);
    note(
      'One pseudonym submits for four areas',
      'yes',
      'Accepted for the first; the second pilot area refused (409); areas outside the pilot refused (403).',
    );
  });

  it('a script on one connection making up contributors', async () => {
    let accepted = 0;
    for (let day = 20; day <= 26; day++) {
      for (let i = 0; i < 50; i++) {
        const fake = new Device();
        const r = await send(
          l,
          post(
            '/v1/contributions',
            await fake.submission('2026-10', 'Kitsilano', nightMusic(LIMITS.batch)),
            { ip: `198.51.100.${i}` },
          ),
          at(`2026-10-${day}`),
        );
        if (r.status === 200) accepted++;
      }
    }
    expect(accepted).toBe(POLICY.networkNewPerMonth);
    await runDaily(l.env, AFTER_CLOSE);
    expect((await publishedCells(l, AFTER_CLOSE)).months).toEqual([]);
    note(
      'A script on one network invents 350 contributors over 7 days',
      'bounded',
      `${accepted} accepted: 5 on the first day, 3 on the second, none after. Short of the 20 an area needs, so nothing was published. Three such networks (home, work, a phone plan) would be enough.`,
    );
  });

  it('a landlord or a bar owner with five phones on five networks', async () => {
    await crowd(l, '2026-10', 'Kitsilano', AREA_MIN, OCTOBER, quarterAtNight);
    await runDaily(l.env, AFTER_CLOSE);
    const before = await nightShare(l);
    // Wanting the opposite picture: nothing at night, all construction by day.
    await crowd(l, '2026-10', 'Kitsilano', 5, at('2026-10-25'), () =>
      Array.from({ length: LIMITS.batch }, () =>
        record({ dayPart: 'afternoon', category: 'construction' }),
      ),
    );
    await runDaily(l.env, AFTER_CLOSE);
    const after = await nightShare(l);
    expect(before).toBe(25);
    expect(after).toBe(20);
    const cell = (await publishedCells(l, AFTER_CLOSE)).months[0]?.areas.Kitsilano;
    expect(cell?.dayPart.afternoon).toBe(40);
    note(
      'Five coordinated devices on five networks among 20 honest contributors',
      'no',
      `Night share ${before}% -> ${after}%; afternoon share 25% -> ${cell?.dayPart.afternoon}% (bound 5/25 = 20 points). Nothing distinguishes them from five neighbours.`,
    );
  });

  it('many networks at once: inventing an area, and shutting everyone else out', async () => {
    let accepted = 0;
    let closed = 0;
    for (let i = 0; i < POLICY.globalNewPerDay + 50; i++) {
      const fake = new Device();
      const r = await send(
        l,
        post(
          '/v1/contributions',
          await fake.submission('2026-10', 'Mount Pleasant', nightMusic(3)),
          { ip: freshIp() },
        ),
        OCTOBER,
      );
      if (r.status === 200) accepted++;
      else if (r.body['error'] === 'closed-today') closed++;
    }
    expect([accepted, closed]).toEqual([POLICY.globalNewPerDay, 50]);
    const honest = new Device();
    const lockedOut = await send(
      l,
      post('/v1/contributions', await honest.submission('2026-10', 'Kitsilano'), { ip: honest.ip }),
      OCTOBER,
    );
    expect(lockedOut.body['error']).toBe('closed-today');
    await runDaily(l.env, AFTER_CLOSE);
    const cell = (await publishedCells(l, AFTER_CLOSE)).months[0]?.areas['Mount Pleasant'];
    expect(cell?.contributors).toBe('200-499');
    note(
      '250 addresses on 250 networks in one day (a proxy pool)',
      'no',
      `${accepted} accepted, then collection closed for the day for everyone, honest contributors included. The invented area was published: "${cell?.contributors} contributors", night share ${cell?.dayPart.night}%. The daily cap bounds the damage per day and is itself a way to deny service.`,
    );
  });

  it('replaying a submission that was seen in transit', async () => {
    const victim = new Device();
    const submission = await victim.submission('2026-10', 'Kitsilano', nightMusic(3));
    await send(l, post('/v1/contributions', submission, { ip: victim.ip }), OCTOBER);
    for (let i = 0; i < 5; i++) {
      const r = await send(l, post('/v1/contributions', submission, { ip: freshIp() }), OCTOBER);
      expect(r.body).toEqual({ accepted: 0, duplicates: 3 });
    }
    expect(await rowCount(l.db)).toBe(3);
    note(
      'Replaying a captured submission five times',
      'yes',
      'Recognised by record handle each time; nothing added. (Capturing it needs to break TLS, and whoever can also holds the pseudonym and could delete that month for the victim.)',
    );
  });

  it('writing into the past or the future', async () => {
    const attacker = new Device();
    const outcomes: unknown[] = [];
    for (const month of ['2026-09', '2026-08', '2025-10', '2026-11', '2027-10'])
      outcomes.push(
        (
          await send(
            l,
            post(
              '/v1/contributions',
              await attacker.submission(month, 'Kitsilano', nightMusic(2)),
              { ip: attacker.ip },
            ),
            OCTOBER,
          )
        ).body['error'],
      );
    expect(outcomes).toEqual(new Array(5).fill('month-closed'));
    note(
      'Backfilling closed months, or filling future ones',
      'yes',
      'All refused. A published month cannot be added to.',
    );
  });

  it('watching the published figures to learn when a neighbour contributes', async () => {
    await crowd(l, '2026-10', 'Kitsilano', AREA_MIN, OCTOBER, quarterAtNight);
    await runDaily(l.env, at('2026-10-21'));
    const duringMonth = JSON.stringify(await publishedCells(l, at('2026-10-21')));
    await crowd(l, '2026-10', 'Kitsilano', 3, at('2026-10-22'), () => nightMusic(5));
    await runDaily(l.env, at('2026-10-23'));
    expect(JSON.stringify(await publishedCells(l, at('2026-10-23')))).toBe(duringMonth);
    expect(JSON.parse(duringMonth)).toMatchObject({ months: [] });
    await runDaily(l.env, AFTER_CLOSE);
    const published = (await publishedCells(l, AFTER_CLOSE)).months[0]?.areas.Kitsilano;
    expect(published?.contributors).toBe('20-49');
    note(
      'Polling /v1/cells during a month to see a contribution arrive',
      'yes',
      `Nothing about an open month is served. After it closes the area shows "${published?.contributors} contributors" and shares rounded to 5 points; 23 contributors and 20 look the same.`,
    );
  });

  it('guessing deletion handles', async () => {
    await crowd(l, '2026-10', 'Kitsilano', 5, OCTOBER, quarterAtNight);
    const ip = freshIp();
    let deleted = 0;
    let limited = 0;
    for (let i = 0; i < 100; i++) {
      const guess = new Device();
      const r = await send(
        l,
        post(
          '/v1/delete',
          {
            format: 'noise-log-crowd-deletion',
            version: 1,
            items: [{ pseudonym: await guess.pseudonym('2026-10') }],
          },
          { ip },
        ),
        OCTOBER,
      );
      if (r.status === 429) limited++;
      else deleted += r.body['deleted'] as number;
    }
    expect(deleted).toBe(0);
    expect(limited).toBe(100 - POLICY.networkRequestsPerDay);
    expect(await rowCount(l.db)).toBe(20);
    note(
      '100 guessed deletion handles from one network',
      'yes',
      `0 deleted; ${limited} refused by the request limit. A handle is 256 random bits.`,
    );
  });

  it('another website sending from a visitor\u2019s browser', async () => {
    const device = new Device();
    const r = await send(
      l,
      post('/v1/contributions', await device.submission('2026-10', 'Kitsilano'), {
        origin: 'https://attacker.example',
      }),
      OCTOBER,
    );
    expect(r.status).toBe(403);
    expect(await rowCount(l.db)).toBe(0);
    note(
      'A page on another site posts from visitors\u2019 browsers',
      'yes',
      'Refused by Origin, so visitors\u2019 addresses cannot be borrowed as "networks". A script outside a browser sets any Origin it likes; this is not a defence against scripts.',
    );
  });
});
