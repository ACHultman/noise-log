import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { aggregateArea, type Row } from '../../src/core/crowd/aggregate.ts';
import { newRid } from '../../src/core/crowd/pseudonym.ts';
import { LIMITS } from '../../src/core/crowd/record.ts';
import { PARAMETERS, Random, drawContributors, makeArea, rowsOf } from '../../sim/model.ts';
import { runDaily } from '../src/app.ts';
import { Device, at, local, post, publishedCells, send, type Local } from './harness.ts';

/**
 * The simulation's households, sent through the real ingestion path and the
 * real daily job. The published figures must be what aggregateArea() gives for
 * the same rows, and in a world with no reporting bias they must land near
 * the truth the simulation knows.
 */
describe('aggregation against the simulation', () => {
  let l: Local;
  const random = new Random(20261224);
  // A world without the two biases, so that the truth is recoverable and the arithmetic can be checked against it.
  const fair = {
    ...PARAMETERS,
    households: 3000,
    nightReportingMedian: 1,
    nightReportingSpread: 0,
  };
  const area = makeArea(random, fair);
  const sent: Row[] = [];
  const CONTRIBUTORS = 150;

  beforeAll(async () => {
    l = await local();
    const households = drawContributors(random, area, CONTRIBUTORS, 0);
    for (const [index, household] of households.entries()) {
      const device = new Device();
      const rows = rowsOf(random, area, household, `d${index}`, LIMITS.perMonth);
      sent.push(...rows);
      // At most twenty records a day from one pseudonym, so a busy household takes a few days.
      for (let offset = 0, day = 5; offset < rows.length; offset += LIMITS.batch, day++) {
        const records = rows.slice(offset, offset + LIMITS.batch).map((r) => ({
          rid: newRid(),
          dayType: r.dayType,
          dayPart: r.dayPart,
          category: r.category,
          length: r.length,
          measured: r.measured,
        }));
        const result = await send(
          l,
          post('/v1/contributions', await device.submission('2026-10', 'Mount Pleasant', records), {
            ip: device.ip,
          }),
          at(`2026-10-${String(day).padStart(2, '0')}`),
        );
        expect(result.body).toEqual({ accepted: records.length, duplicates: 0 });
      }
    }
    await runDaily(l.env, at('2026-11-08'));
  }, 180_000);
  afterAll(() => l.close());

  it('publishes exactly what the estimator gives for the rows that were sent', async () => {
    const cell = (await publishedCells(l, at('2026-11-08'))).months[0]?.areas['Mount Pleasant'];
    expect(cell).toEqual(aggregateArea(sent, 31));
    expect(cell?.contributors).toBe('100-199');
  });

  it('lands within ten points of the true night share when nothing biases who reports', async () => {
    const cell = (await publishedCells(l, at('2026-11-08'))).months[0]?.areas['Mount Pleasant'];
    const truth = area.trueNightShare * 100;
    expect(cell?.dayPart.night).not.toBeNull();
    expect(Math.abs((cell?.dayPart.night ?? 0) - truth)).toBeLessThanOrEqual(10);
  });

  it('is off by the bias, as the simulation says, when the bothered log more at night', () => {
    const biased = makeArea(new Random(99), {
      ...PARAMETERS,
      households: 3000,
      nightReportingMedian: 2,
      nightReportingSpread: 0,
    });
    const r = new Random(100);
    const rows = drawContributors(r, biased, 200, 1).flatMap((h, i) =>
      rowsOf(r, biased, h, `b${i}`, LIMITS.perMonth),
    );
    const cell = aggregateArea(rows, 30);
    expect((cell?.dayPart.night ?? 0) - biased.trueNightShare * 100).toBeGreaterThan(5);
  });
});
