import { type Biquad, type FirstOrder, cascade, cascadeDb, magnitude, scale } from './biquad.ts';

/**
 * Frequency weightings A and C, IEC 61672-1.
 *
 * The standard defines both by analogue transfer functions. C has two zeros
 * at the origin and double poles at f1 and f4. A adds two more zeros and
 * single poles at f2 and f3. Both are normalised to 0 dB at 1 kHz. The pole
 * frequencies follow from the reference values below (IEC 61672-1 Annex E)
 * and come out at the familiar 20.6 Hz, 107.7 Hz, 737.9 Hz and 12 194 Hz.
 */
const F_R = 1000;
const F_L = 10 ** 1.5;
const F_H = 10 ** 3.9;
const F_A = 10 ** 2.45;
const D = Math.SQRT1_2;

function outerPoles(): [number, number] {
  const c = F_L ** 2 * F_H ** 2;
  const b = (F_R ** 2 + c / F_R ** 2 - D * (F_L ** 2 + F_H ** 2)) / (1 - D);
  const root = Math.sqrt(b * b - 4 * c);
  return [Math.sqrt((-b - root) / 2), Math.sqrt((-b + root) / 2)];
}

const [F1, F4] = outerPoles();
const F2 = ((3 - Math.sqrt(5)) / 2) * F_A;
const F3 = ((3 + Math.sqrt(5)) / 2) * F_A;

export const WEIGHTING_POLES = { f1: F1, f2: F2, f3: F3, f4: F4 } as const;

function analogueC(f: number): number {
  const f2 = f * f;
  return (F4 ** 2 * f2) / ((f2 + F1 ** 2) * (f2 + F4 ** 2));
}

function analogueA(f: number): number {
  const f2 = f * f;
  return (analogueC(f) * f2) / (Math.sqrt(f2 + F2 ** 2) * Math.sqrt(f2 + F3 ** 2));
}

const A_1K = analogueA(1000);
const C_1K = analogueC(1000);

/** The analogue A-weighting curve in dB at `frequency` Hz. This is the target. */
export function aWeightingDb(frequency: number): number {
  return 20 * Math.log10(analogueA(frequency) / A_1K);
}

/** The analogue C-weighting curve in dB at `frequency` Hz. */
export function cWeightingDb(frequency: number): number {
  return 20 * Math.log10(analogueC(frequency) / C_1K);
}

/** s / (s + w): bilinear transform with the corner pre-warped. */
function highPass(corner: number, sampleRate: number): FirstOrder {
  const k = Math.tan((Math.PI * corner) / sampleRate);
  return { b0: 1 / (1 + k), b1: -1 / (1 + k), a1: -(1 - k) / (1 + k) };
}

/**
 * w / (s + w) for the 12.2 kHz poles.
 *
 * The bilinear transform puts a zero at Nyquist. At 44.1 or 48 kHz that pulls
 * the top octave down long before the analogue curve falls. A first-order
 * digital section has a squared magnitude (A + B c) / (1 + D c) with
 * c = cos(w): three free numbers. They are fitted so the section equals the
 * analogue response exactly at DC and at two frequencies near the top of the
 * band, then factored back to a minimum-phase section. The same method is in
 * my too-loud repo; the tests here measure what it leaves over.
 */
function lowPassMatched(corner: number, sampleRate: number): FirstOrder {
  const target = (f: number): number => 1 / (1 + (f / corner) ** 2);
  const fa = Math.min(10_000, 0.23 * sampleRate);
  const fb = Math.min(20_000, 0.45 * sampleRate);
  const ca = Math.cos((2 * Math.PI * fa) / sampleRate);
  const cb = Math.cos((2 * Math.PI * fb) / sampleRate);
  const ga = target(fa);
  const gb = target(fb);

  // A + B c - g D c = g at c = 1 (g = 1), ca and cb. Subtract the first.
  const m11 = ca - 1;
  const m12 = 1 - ga * ca;
  const m21 = cb - 1;
  const m22 = 1 - gb * cb;
  const det = m11 * m22 - m12 * m21;
  const b = ((ga - 1) * m22 - m12 * (gb - 1)) / det;
  const d = (m11 * (gb - 1) - (ga - 1) * m21) / det;
  const a = 1 + d - b;

  const a1 = d === 0 ? 0 : (1 - Math.sqrt(1 - d * d)) / d;
  const s = 1 + a1 * a1;
  const plus = Math.sqrt((a + b) * s);
  const minus = Math.sqrt(Math.max(0, (a - b) * s));
  return { b0: (plus + minus) / 2, b1: (plus - minus) / 2, a1 };
}

function normalise(sections: Biquad[], sampleRate: number): Biquad[] {
  let g = 1;
  for (const s of sections) g *= magnitude(s, 1000, sampleRate);
  const [first, ...rest] = sections as [Biquad, ...Biquad[]];
  return [scale(first, 1 / g), ...rest];
}

function check(sampleRate: number): void {
  if (!(sampleRate >= 8000 && sampleRate <= 384_000)) {
    throw new RangeError(`sample rate ${sampleRate} Hz is outside 8 kHz to 384 kHz`);
  }
}

/** Three biquads implementing A-weighting at `sampleRate`, 0 dB at 1 kHz. */
export function aWeighting(sampleRate: number): Biquad[] {
  check(sampleRate);
  const hp1 = highPass(F1, sampleRate);
  const lp4 = lowPassMatched(F4, sampleRate);
  return normalise(
    [
      cascade(hp1, hp1),
      cascade(highPass(F2, sampleRate), highPass(F3, sampleRate)),
      cascade(lp4, lp4),
    ],
    sampleRate,
  );
}

/** Two biquads implementing C-weighting at `sampleRate`, 0 dB at 1 kHz. */
export function cWeighting(sampleRate: number): Biquad[] {
  check(sampleRate);
  const hp1 = highPass(F1, sampleRate);
  const lp4 = lowPassMatched(F4, sampleRate);
  return normalise([cascade(hp1, hp1), cascade(lp4, lp4)], sampleRate);
}

/** Response in dB of the digital A filter, for checking it against the curve. */
export function aFilterDb(frequency: number, sampleRate: number): number {
  return cascadeDb(aWeighting(sampleRate), frequency, sampleRate);
}

/** Response in dB of the digital C filter. */
export function cFilterDb(frequency: number, sampleRate: number): number {
  return cascadeDb(cWeighting(sampleRate), frequency, sampleRate);
}
