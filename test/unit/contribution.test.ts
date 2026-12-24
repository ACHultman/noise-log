import { describe, expect, it } from 'vitest';

import {
  CONTRIBUTION_FORMAT,
  CONTRIBUTION_VERSION,
  VANCOUVER_LOCAL_AREAS,
  contributionSet,
  durationBucket,
  parseArea,
  toContribution,
} from '../../src/core/contribution.ts';
import { baseline, capture, incident } from './fixtures.ts';

const area = parseArea('Mount Pleasant');

describe('the contribution record', () => {
  const full = incident('2026-03-02', '06:02', 7, {
    note: 'Jackhammer at 1234 Example St, unit 302 heard it too',
    sourceDescription: 'the site across the lane',
    place: 'Bedroom',
    capture: capture({ deviceLabel: "Adam's AirPods", browser: 'Chrome 140 on Android' }),
    clip: {
      id: 'clip-1',
      mime: 'audio/mp4',
      bytes: 10,
      seconds: 30,
      sha256: 'a'.repeat(64),
      offsetSeconds: 1,
    },
    clockCheck: { skewMs: 300, atUtc: '2026-03-02T14:02:01Z' },
  });

  it('has exactly these fields and no others', () => {
    const r = toContribution(full, [baseline('2026-03-01', '05:50')], null, area);
    expect(Object.keys(r).sort()).toEqual(
      [
        'aboveDb',
        'area',
        'bands',
        'basis',
        'cMinusA',
        'category',
        'clipped',
        'date',
        'deviceClass',
        'duration',
        'hour',
        'maxAboveDb',
        'measured',
        'processing',
        'weekday',
      ].sort(),
    );
    expect(r).toMatchObject({
      date: '2026-03-02',
      hour: 6,
      weekday: 1,
      area: { scheme: 'vancouver-local-area', id: 'Mount Pleasant' },
      category: 'construction',
      duration: '5-to-15-min',
      measured: true,
      basis: 'baseline',
      aboveDb: 18,
      maxAboveDb: 31,
      cMinusA: 6,
      deviceClass: 'Chrome on Android',
      processing: 'off',
      clipped: false,
    });
    expect(r.bands.find((b) => b.hz === 1000)?.reOneKilohertzDb).toBe(0);
    expect(r.bands.find((b) => b.hz === 63)?.reOneKilohertzDb).toBe(3);
  });

  it('carries nothing a person typed, no ids, no exact times and no device names', () => {
    const json = JSON.stringify(
      contributionSet([full], [baseline('2026-03-01', '05:50')], null, area),
    );
    for (const secret of [
      'Jackhammer',
      'Example St',
      '302',
      'lane',
      'Bedroom',
      'AirPods',
      full.id,
      'clip-1',
      'aaaa',
      '06:02',
      '14:02',
      ':02',
      '140',
      'America/Vancouver',
      'dBFS',
      '-40',
    ]) {
      expect(json, secret).not.toContain(secret);
    }
  });

  it('reduces a manual entry to when, what and roughly how long', () => {
    const r = toContribution(
      incident('2026-03-08', '09:15', 20, { kind: 'manual', level: null, capture: null }),
      [],
      null,
      null,
    );
    expect(r).toMatchObject({
      measured: false,
      basis: 'none',
      aboveDb: null,
      bands: [],
      deviceClass: null,
      processing: null,
      area: null,
      duration: '15-to-60-min',
    });
  });

  it('buckets durations', () => {
    expect(durationBucket(59)).toBe('under-1-min');
    expect(durationBucket(60)).toBe('1-to-5-min');
    expect(durationBucket(899)).toBe('5-to-15-min');
    expect(durationBucket(3600)).toBe('1-to-4-h');
    expect(durationBucket(50_000)).toBe('over-4-h');
  });

  it('is versioned, says what it omits, and does not keep the order of the log', () => {
    const a = incident('2026-03-02', '06:02', 7);
    const b = incident('2026-03-01', '23:00', 30, { category: 'music' });
    const set = contributionSet([a, b], [], null, null);
    expect(set.format).toBe(CONTRIBUTION_FORMAT);
    expect(set.version).toBe(CONTRIBUTION_VERSION);
    expect(set.omits).toContain('audio');
    expect(contributionSet([b, a], [], null, null)).toEqual(set);
  });

  it('accepts only an area from the list', () => {
    expect(VANCOUVER_LOCAL_AREAS).toHaveLength(22);
    expect(parseArea('Kitsilano')).toEqual({ scheme: 'vancouver-local-area', id: 'Kitsilano' });
    expect(parseArea('1234 Example St')).toBeNull();
  });
});
