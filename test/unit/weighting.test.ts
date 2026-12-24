import { describe, expect, it } from 'vitest';

import {
  WEIGHTING_POLES,
  aFilterDb,
  aWeighting,
  aWeightingDb,
  cFilterDb,
  cWeightingDb,
} from '../../src/core/dsp/weighting.ts';
import { Cascade } from '../../src/core/dsp/biquad.ts';
import { sine } from './signals.ts';

// IEC 61672-1:2013 Table 3, nominal frequency: [A, C] in dB. The standard
// computes these at the exact base-10 frequencies 10^(n/10) and rounds to 0.1.
const TABLE: [number, number, number][] = [
  [10, -70.4, -14.3],
  [12.5, -63.4, -11.2],
  [16, -56.7, -8.5],
  [20, -50.5, -6.2],
  [25, -44.7, -4.4],
  [31.5, -39.4, -3.0],
  [40, -34.6, -2.0],
  [50, -30.2, -1.3],
  [63, -26.2, -0.8],
  [80, -22.5, -0.5],
  [100, -19.1, -0.3],
  [125, -16.1, -0.2],
  [160, -13.4, -0.1],
  [200, -10.9, 0.0],
  [250, -8.6, 0.0],
  [315, -6.6, 0.0],
  [400, -4.8, 0.0],
  [500, -3.2, 0.0],
  [630, -1.9, 0.0],
  [800, -0.8, 0.0],
  [1000, 0.0, 0.0],
  [1250, 0.6, 0.0],
  [1600, 1.0, -0.1],
  [2000, 1.2, -0.2],
  [2500, 1.3, -0.3],
  [3150, 1.2, -0.5],
  [4000, 1.0, -0.8],
  [5000, 0.5, -1.3],
  [6300, -0.1, -2.0],
  [8000, -1.1, -3.0],
  [10000, -2.5, -4.4],
  [12500, -4.3, -6.2],
  [16000, -6.6, -8.5],
  [20000, -9.3, -11.2],
];

/** The exact frequency the standard means by a nominal one. */
const exact = (index: number): number => 1000 * 10 ** ((index - 20) / 10);

describe('the analogue curves', () => {
  it('derive the pole frequencies the standard prints', () => {
    expect(WEIGHTING_POLES.f1).toBeCloseTo(20.598997, 5);
    expect(WEIGHTING_POLES.f2).toBeCloseTo(107.65265, 4);
    expect(WEIGHTING_POLES.f3).toBeCloseTo(737.86223, 4);
    expect(WEIGHTING_POLES.f4).toBeCloseTo(12194.217, 2);
  });

  it('reproduce every row of the IEC 61672-1 table to its printed 0.1 dB', () => {
    TABLE.forEach(([nominal, a, c], i) => {
      expect(Math.abs(aWeightingDb(exact(i)) - a), `A at ${nominal} Hz`).toBeLessThan(0.0501);
      expect(Math.abs(cWeightingDb(exact(i)) - c), `C at ${nominal} Hz`).toBeLessThan(0.0501);
    });
  });
});

describe('the digital filters against the analogue curves', () => {
  // [sample rate, worst error allowed up to 10 kHz, worst allowed up to 20 kHz]
  const RATES: [number, number, number][] = [
    [16000, 0.25, 0.25],
    [22050, 0.25, 0.25],
    [32000, 0.25, 0.4],
    [44100, 0.15, 0.5],
    [48000, 0.1, 0.35],
    [88200, 0.02, 0.02],
    [96000, 0.02, 0.02],
    [192000, 0.01, 0.01],
  ];

  for (const [rate, to10k, to20k] of RATES) {
    it(`at ${rate} Hz stays within ${to10k} dB to 10 kHz and ${to20k} dB to 20 kHz`, () => {
      TABLE.forEach(([nominal], i) => {
        const f = exact(i);
        if (f > 0.45 * rate) return;
        const limit = f <= 10_100 ? to10k : to20k;
        expect(Math.abs(aFilterDb(f, rate) - aWeightingDb(f)), `A at ${nominal} Hz`).toBeLessThan(
          limit,
        );
        expect(Math.abs(cFilterDb(f, rate) - cWeightingDb(f)), `C at ${nominal} Hz`).toBeLessThan(
          limit,
        );
      });
    });
  }

  it('is exactly 0 dB at 1 kHz at every rate', () => {
    for (const [rate] of RATES) {
      expect(Math.abs(aFilterDb(1000, rate))).toBeLessThan(1e-9);
      expect(Math.abs(cFilterDb(1000, rate))).toBeLessThan(1e-9);
    }
  });

  it('refuses a sample rate it was not designed for', () => {
    expect(() => aWeighting(4000)).toThrow(RangeError);
    expect(() => aWeighting(Number.NaN)).toThrow(RangeError);
  });
});

describe('the filter as it actually runs', () => {
  // The response above is computed from coefficients. This runs samples
  // through the same code the worklet runs and measures what comes out.
  for (const rate of [44100, 48000]) {
    for (const f of [31.5, 63, 125, 1000, 4000, 8000]) {
      it(`a ${f} Hz sine at ${rate} Hz comes out at the A-weighted level`, () => {
        const filter = new Cascade(aWeighting(rate));
        const x = sine(f, 0.5, 3, rate);
        let sum = 0;
        let n = 0;
        for (let i = 0; i < x.length; i++) {
          const y = filter.step(x[i] as number);
          // Skip the first second: the 20.6 Hz poles take a while to settle.
          if (i >= rate) {
            sum += y * y;
            n++;
          }
        }
        const gain = 10 * Math.log10(sum / n / 0.125);
        expect(Math.abs(gain - aWeightingDb(f))).toBeLessThan(0.15);
      });
    }
  }
});
