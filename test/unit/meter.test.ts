import { describe, expect, it } from 'vitest';

import { OCTAVE_NOMINAL, octaveBands } from '../../src/core/dsp/bands.ts';
import { FLOOR_DB, LevelMeter } from '../../src/core/dsp/meter.ts';
import { aWeightingDb, cWeightingDb } from '../../src/core/dsp/weighting.ts';
import { concat, feed, pink, sine, white } from './signals.ts';

const RATE = 48000;
const db = (ms: number): number => 10 * Math.log10(ms);

function measure(signal: Float32Array, rate = RATE) {
  const meter = new LevelMeter(rate);
  feed(meter, signal);
  return meter.summary();
}

describe('Leq', () => {
  it('reads a 1 kHz sine of amplitude 0.1 as -23.0 dBFS on A, C and Z', () => {
    const s = measure(sine(1000, 0.1, 10, RATE));
    expect(s.leqA).toBeCloseTo(-23.0, 1);
    expect(s.leqC).toBeCloseTo(-23.0, 1);
    expect(s.leqZ).toBeCloseTo(-23.0, 1);
    expect(s.seconds).toBe(10);
  });

  it('reads a full-scale sine as -3.0 dBFS and flags it as clipped', () => {
    const s = measure(sine(1000, 1, 5, RATE));
    expect(s.leqZ).toBeCloseTo(-3.0, 1);
    expect(s.peak).toBeCloseTo(0, 1);
    expect(s.clippedSamples).toBeGreaterThan(0);
  });

  it('does not flag a signal 6 dB under full scale', () => {
    expect(measure(sine(1000, 0.5, 2, RATE)).clippedSamples).toBe(0);
  });

  it('applies the weighting: a 63 Hz sine drops 26.2 dB on A and 0.8 dB on C', () => {
    const s = measure(sine(63, 0.1, 20, RATE));
    expect(s.leqZ).toBeCloseTo(-23.0, 1);
    expect(s.leqA - s.leqZ).toBeCloseTo(aWeightingDb(63), 0);
    expect(Math.abs(s.leqA - s.leqZ - aWeightingDb(63))).toBeLessThan(0.3);
    expect(Math.abs(s.leqC - s.leqZ - cWeightingDb(63))).toBeLessThan(0.2);
    // This is the bass problem in one number: C minus A.
    expect(s.leqC - s.leqA).toBeGreaterThan(24);
  });

  it('is an energy average: 5 s at -20 and 5 s at -40 is -23.0, not -30', () => {
    const loud = sine(1000, Math.SQRT2 * 0.1, 5, RATE);
    const quiet = sine(1000, Math.SQRT2 * 0.01, 5, RATE);
    const s = measure(concat(loud, quiet));
    expect(Math.abs(s.leqA - db((0.01 + 0.0001) / 2))).toBeLessThan(0.15);
  });

  it('gives the same answer at 44.1 kHz, 48 kHz and 16 kHz', () => {
    for (const rate of [16000, 44100, 48000]) {
      const s = measure(sine(1000, 0.1, 5, rate), rate);
      expect(Math.abs(s.leqA + 23.01)).toBeLessThan(0.15);
    }
  });

  it('does not care how the samples are cut into blocks', () => {
    const x = white(0.05, 4, RATE);
    const a = new LevelMeter(RATE);
    const b = new LevelMeter(RATE);
    feed(a, x, 128);
    feed(b, x, 4096);
    expect(a.summary()).toEqual(b.summary());
  });

  it('removes a DC offset from the unweighted level', () => {
    const x = sine(1000, 0.1, 10, RATE);
    for (let i = 0; i < x.length; i++) x[i] = (x[i] as number) + 0.2;
    const s = measure(x);
    expect(Math.abs(s.leqZ + 23.0)).toBeLessThan(0.2);
    expect(Math.abs(s.leqA + 23.0)).toBeLessThan(0.15);
  });

  it('reports silence as the floor and survives NaN samples', () => {
    const s = measure(new Float32Array(RATE * 2));
    expect(s.leqA).toBe(FLOOR_DB);
    expect(s.lafMax).toBe(FLOOR_DB);
    const x = sine(1000, 0.1, 2, RATE);
    x[100] = Number.NaN;
    expect(Number.isFinite(measure(x).leqA)).toBe(true);
  });
});

describe('fast time weighting', () => {
  it('settles on the level of a steady tone', () => {
    const s = measure(sine(1000, 0.1, 5, RATE));
    expect(Math.abs(s.lafMax + 23.0)).toBeLessThan(0.3);
  });

  it('reads a 200 ms tone burst about 1.0 dB under its steady level', () => {
    // IEC 61672-1 Table 4: a 200 ms burst of 4 kHz reads -1.0 dB on F
    // relative to the steady tone. 4 kHz is +1.0 dB on A.
    const burst = concat(
      new Float32Array(RATE),
      sine(4000, 0.1, 0.2, RATE),
      new Float32Array(RATE),
    );
    const s = measure(burst);
    const steady = -23.01 + aWeightingDb(4000);
    expect(Math.abs(s.lafMax - (steady - 1.0))).toBeLessThan(0.3);
  });

  it('reads a 50 ms burst about 4.8 dB under', () => {
    const burst = concat(
      new Float32Array(RATE),
      sine(4000, 0.1, 0.05, RATE),
      new Float32Array(RATE),
    );
    const steady = -23.01 + aWeightingDb(4000);
    expect(Math.abs(measure(burst).lafMax - (steady - 4.8))).toBeLessThan(0.4);
  });
});

describe('percentile levels', () => {
  it('finds L10 and L90 of a signal that is loud 20% of the time', () => {
    // 2 s loud, 8 s quiet, five times over. Loud -20 dBFS, quiet -50 dBFS.
    const loud = sine(1000, Math.SQRT2 * 0.1, 2, RATE);
    const quiet = sine(1000, Math.SQRT2 * 0.1 * 10 ** (-30 / 20), 8, RATE);
    const s = measure(concat(loud, quiet, loud, quiet, loud, quiet, loud, quiet, loud, quiet));
    expect(Math.abs((s.l10 as number) + 20)).toBeLessThan(0.5);
    expect(Math.abs((s.l90 as number) + 50)).toBeLessThan(0.5);
    expect(Math.abs((s.l50 as number) + 50)).toBeLessThan(0.5);
    expect(Math.abs(s.lafMax + 20)).toBeLessThan(0.3);
  });

  it('puts all three on the level of a steady tone', () => {
    const s = measure(sine(1000, 0.1, 10, RATE));
    for (const l of [s.l10, s.l50, s.l90]) expect(Math.abs((l as number) + 23.0)).toBeLessThan(0.2);
  });

  it('orders them for noise: L10 above L50 above L90', () => {
    const s = measure(white(0.05, 10, RATE));
    expect(s.l10 as number).toBeGreaterThan(s.l50 as number);
    expect(s.l50 as number).toBeGreaterThan(s.l90 as number);
  });

  it('declines to give percentiles for under a second and a half', () => {
    const s = measure(sine(1000, 0.1, 1.2, RATE));
    expect(s.l10).toBeNull();
    expect(s.l90).toBeNull();
  });
});

describe('octave bands', () => {
  it('uses the IEC 61260 base-10 centres and edges', () => {
    const bands = octaveBands(RATE);
    expect(bands.map((b) => b.nominal)).toEqual([...OCTAVE_NOMINAL]);
    const k1 = bands.find((b) => b.nominal === 1000);
    expect(k1?.low).toBeCloseTo(707.946, 2);
    expect(k1?.high).toBeCloseTo(1412.538, 2);
    const b31 = bands[0];
    expect(b31?.centre).toBeCloseTo(31.623, 2);
  });

  it('drops bands that do not fit under Nyquist', () => {
    expect(octaveBands(16000).map((b) => b.nominal)).toEqual([
      31.5, 63, 125, 250, 500, 1000, 2000, 4000,
    ]);
  });

  for (const f of [31.5, 63, 125, 1000, 8000]) {
    it(`puts a ${f} Hz sine in the ${f} Hz band and nowhere else`, () => {
      const s = measure(sine(f, 0.1, 10, RATE));
      for (const band of s.bands) {
        if (band.hz === f) expect(Math.abs(band.leq + 23.0)).toBeLessThan(0.3);
        else expect(band.leq).toBeLessThan(-23 - 30);
      }
    });
  }

  it('reads white noise as rising 3 dB per octave', () => {
    const s = measure(white(0.05, 60, RATE));
    for (let i = 1; i < s.bands.length; i++) {
      const step = (s.bands[i]?.leq as number) - (s.bands[i - 1]?.leq as number);
      expect(Math.abs(step - 3.01), `${s.bands[i]?.hz} Hz`).toBeLessThan(i === 1 ? 1.5 : 0.8);
    }
  });

  it('reads pink noise as flat within 1 dB from 63 Hz to 8 kHz', () => {
    const s = measure(pink(0.05, 60, RATE));
    const levels = s.bands.filter((b) => b.hz >= 63).map((b) => b.leq);
    expect(Math.max(...levels) - Math.min(...levels)).toBeLessThan(1.0);
  });

  it('adds up: the bands of white noise sum to nearly the whole level', () => {
    // The nine bands cover 22 Hz to 11.2 kHz of a 24 kHz bandwidth.
    const s = measure(white(0.05, 30, RATE));
    const sum = db(s.bands.reduce((t, b) => t + 10 ** (b.leq / 10), 0));
    const expected = s.leqZ + db((11220 - 22.4) / 24000);
    expect(Math.abs(sum - expected)).toBeLessThan(0.3);
  });

  it('gives no bands for a signal shorter than one frame', () => {
    expect(measure(sine(1000, 0.1, 0.1, RATE)).bands).toEqual([]);
  });
});

describe('the trace', () => {
  it('has one point per whole second, each the level of that second', () => {
    const s = measure(concat(sine(1000, 0.1, 3, RATE), sine(1000, 0.01, 2.5, RATE)));
    expect(s.trace.a).toHaveLength(5);
    expect(s.trace.c).toHaveLength(5);
    expect(s.trace.a[1]).toBeCloseTo(-23.0, 1);
    expect(Math.abs((s.trace.a[4] as number) + 43.0)).toBeLessThan(0.2);
  });

  it('stops growing at the cap but keeps measuring', () => {
    const meter = new LevelMeter(8000, { maxTraceSeconds: 3 });
    feed(meter, sine(1000, 0.1, 6, 8000));
    const s = meter.summary();
    expect(s.trace.a).toHaveLength(3);
    expect(s.seconds).toBe(6);
  });
});

describe('live readings', () => {
  it('reports clipping once, then not again', () => {
    const meter = new LevelMeter(RATE);
    feed(meter, sine(1000, 1, 0.5, RATE));
    expect(meter.live().clippedSince).toBeGreaterThan(0);
    feed(meter, sine(1000, 0.1, 0.5, RATE));
    const live = meter.live();
    expect(live.clippedSince).toBe(0);
    expect(live.seconds).toBe(1);
  });
});
