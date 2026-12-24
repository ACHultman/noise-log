import { describe, expect, it } from 'vitest';

import type { Calibration } from '../../src/core/model.ts';
import {
  absolute,
  chooseBaseline,
  describeLevel,
  hoursApart,
  incomparable,
  processing,
} from '../../src/core/relative.ts';
import { baseline, capture, incident, level } from './fixtures.ts';

describe('what the browser said it did', () => {
  it('is off only when all three are reported off', () => {
    expect(processing(capture()).overall).toBe('off');
    expect(processing(capture({ noiseSuppression: null })).overall).toBe('unknown');
    expect(processing(capture({ autoGainControl: true })).overall).toBe('on');
    expect(processing(capture({ voiceIsolation: true })).overall).toBe('on');
  });

  it('reads Safari, which reports only echo cancellation, as unknown', () => {
    const safari = capture({
      autoGainControl: null,
      noiseSuppression: null,
      echoCancellation: false,
      browser: 'Safari 26 on iPhone',
    });
    expect(processing(safari)).toEqual({
      autoGainControl: 'unknown',
      noiseSuppression: 'unknown',
      echoCancellation: 'off',
      overall: 'unknown',
    });
  });
});

describe('whether two captures can be compared', () => {
  it('ignores a browser version bump', () => {
    expect(
      incomparable(
        capture({ browser: 'Chrome 140 on Android' }),
        capture({ browser: 'Chrome 141 on Android' }),
      ),
    ).toEqual([]);
  });
  it('refuses a different browser, microphone or processing state', () => {
    expect(incomparable(capture(), capture({ browser: 'Firefox 140 on Android' }))).toHaveLength(1);
    expect(
      incomparable(capture({ deviceLabel: 'Built-in' }), capture({ deviceLabel: 'USB mic' })),
    ).toHaveLength(1);
    expect(incomparable(capture(), capture({ autoGainControl: true }))).toHaveLength(1);
  });
});

describe('choosing a baseline', () => {
  it('measures time of day the short way round the clock', () => {
    expect(hoursApart(23 * 60, 60)).toBe(2);
    expect(hoursApart(6 * 60, 18 * 60)).toBe(12);
  });

  it('prefers the same room, then the nearest time of day', () => {
    const i = incident('2026-03-02', '06:00', 5, { place: 'Bedroom' });
    const kitchen = baseline('2026-03-01', '06:00', { place: 'Kitchen' });
    const bedroomAfternoon = baseline('2026-03-01', '15:00', { place: 'bedroom ' });
    const bedroomDawn = baseline('2026-02-20', '05:30', { place: 'Bedroom' });
    expect(chooseBaseline(i, [kitchen, bedroomAfternoon, bedroomDawn])?.baseline.id).toBe(
      bedroomDawn.id,
    );
    expect(chooseBaseline(i, [kitchen, bedroomAfternoon])?.baseline.id).toBe(bedroomAfternoon.id);
  });

  it('prefers a comparable capture over the same room', () => {
    const i = incident('2026-03-02', '06:00', 5);
    const otherPhone = baseline('2026-03-01', '06:00', {
      capture: capture({ browser: 'Safari 26 on iPhone' }),
    });
    const kitchen = baseline('2026-03-01', '12:00', { place: 'Kitchen' });
    expect(chooseBaseline(i, [otherPhone, kitchen])?.baseline.id).toBe(kitchen.id);
  });
});

describe('describing a level', () => {
  it('gives the difference from the quiet baseline in whole decibels', () => {
    const d = describeLevel(
      incident('2026-03-02', '06:02', 7),
      [baseline('2026-03-01', '05:50')],
      null,
    );
    expect(d?.basis).toBe('baseline');
    expect(d?.aboveDb).toBe(18);
    expect(d?.maxAboveDb).toBe(31);
    expect(d?.headline).toBe("About 18 dB above the room's quiet baseline");
    expect(d?.caveats).toEqual([]);
    expect(d?.absolute).toBeNull();
  });

  it('falls back to the recording\u2019s own L90 and says what that costs', () => {
    const d = describeLevel(incident('2026-03-02', '06:02', 7), [], null);
    expect(d?.basis).toBe('own-background');
    expect(d?.aboveDb).toBe(15);
    expect(d?.headline).toMatch(/quietest tenth of the same recording/);
    expect(d?.caveats.join(' ')).toMatch(/never paused/);
  });

  it('does not call 2 dB a difference', () => {
    const quiet = incident('2026-03-02', '06:02', 7, { level: level({ leqA: -56.5 }) });
    expect(describeLevel(quiet, [baseline('2026-03-01', '05:50')], null)?.headline).toMatch(
      /^Not clearly above/,
    );
  });

  it('will not use a baseline from another browser, and says why', () => {
    const d = describeLevel(
      incident('2026-03-02', '06:02', 7),
      [baseline('2026-03-01', '05:50', { capture: capture({ browser: 'Safari 26 on iPhone' }) })],
      null,
    );
    expect(d?.basis).toBe('own-background');
    expect(d?.caveats.join(' ')).toMatch(/a different browser or device/);
  });

  it('flags gain control, clipping, gaps, a short recording and a far-off baseline', () => {
    const d = describeLevel(
      incident('2026-03-02', '14:00', 7, {
        capture: capture({ autoGainControl: true }),
        level: level({ clippedSamples: 12, seconds: 200 }),
        wallSeconds: 420,
      }),
      [
        baseline('2026-03-01', '03:00', {
          capture: capture({ autoGainControl: true }),
          place: 'Kitchen',
        }),
      ],
      null,
    );
    const all = d?.caveats.join(' ') ?? '';
    expect(all).toMatch(/automatic gain control switched on/);
    expect(all).toMatch(/reached its maximum/);
    expect(all).toMatch(/200 s of sound in 420 s/);
    expect(all).toMatch(/different part of the home/);
    expect(all).toMatch(/11 hours apart/);
    expect(
      describeLevel(
        incident('2026-03-02', '14:00', 0.05, { level: level({ seconds: 3 }) }),
        [],
        null,
      )?.caveats.join(' '),
    ).toMatch(/too short/);
  });

  it('marks low-frequency content from C minus A', () => {
    const bass = incident('2026-03-02', '23:30', 20, { level: level({ leqA: -45, leqC: -29 }) });
    const d = describeLevel(bass, [], null);
    expect(d?.cMinusA).toBe(16);
    expect(d?.lowFrequency).toBe(true);
    expect(describeLevel(incident('2026-03-02', '23:30', 20), [], null)?.lowFrequency).toBe(false);
  });

  it('has nothing to say about a manual entry', () => {
    expect(
      describeLevel(
        incident('2026-03-02', '06:02', 7, { kind: 'manual', level: null, capture: null }),
        [],
        null,
      ),
    ).toBeNull();
  });
});

describe('absolute estimates', () => {
  const calibration: Calibration = {
    id: 'cal',
    atUtc: '2026-02-01T20:00:00Z',
    referenceDbA: 65,
    measuredLeqA: -35,
    referenceToleranceDb: 1.5,
    referenceDescription: 'Class 2 meter',
    capture: capture(),
  };

  it('are never given without a calibration', () => {
    expect(absolute(-40, capture(), null)).toBeNull();
  });

  it('apply the offset and state an uncertainty of at least the phone allowance', () => {
    // -40 dBFS + (65 - -35) = 60 dB(A). sqrt(1.5^2 + 3^2) = 3.35, rounded up to 4.
    expect(absolute(-40, capture(), calibration)).toEqual({ dbA: 60, uncertaintyDb: 4 });
  });

  it('widen the uncertainty far from the level calibrated at', () => {
    expect(absolute(-65, capture(), calibration)).toEqual({ dbA: 35, uncertaintyDb: 6 });
  });

  it('are withheld when processing is on, or the capture chain differs', () => {
    expect(absolute(-40, capture({ autoGainControl: true }), calibration)).toBeNull();
    expect(absolute(-40, capture({ browser: 'Firefox 140 on Android' }), calibration)).toBeNull();
    expect(
      absolute(
        -40,
        capture({ autoGainControl: null, echoCancellation: null, noiseSuppression: null }),
        calibration,
      ),
    ).toBeNull();
  });

  it('are allowed on Safari when echo cancellation is confirmed off', () => {
    const safari = capture({
      autoGainControl: null,
      noiseSuppression: null,
      browser: 'Safari 26 on iPhone',
    });
    expect(absolute(-40, safari, { ...calibration, capture: safari })).toEqual({
      dbA: 60,
      uncertaintyDb: 4,
    });
  });
});
