/**
 * Second-order IIR sections, direct form I coefficients:
 *   y[n] = b0 x[n] + b1 x[n-1] + b2 x[n-2] - a1 y[n-1] - a2 y[n-2]
 */
export interface Biquad {
  readonly b0: number;
  readonly b1: number;
  readonly b2: number;
  readonly a1: number;
  readonly a2: number;
}

/** A first-order section: y[n] = b0 x[n] + b1 x[n-1] - a1 y[n-1]. */
export interface FirstOrder {
  readonly b0: number;
  readonly b1: number;
  readonly a1: number;
}

/** Two first-order sections multiplied out into one biquad. */
export function cascade(p: FirstOrder, q: FirstOrder): Biquad {
  return {
    b0: p.b0 * q.b0,
    b1: p.b0 * q.b1 + p.b1 * q.b0,
    b2: p.b1 * q.b1,
    a1: p.a1 + q.a1,
    a2: p.a1 * q.a1,
  };
}

export function scale(s: Biquad, gain: number): Biquad {
  return { ...s, b0: s.b0 * gain, b1: s.b1 * gain, b2: s.b2 * gain };
}

/** Magnitude (linear) of one section at `frequency` Hz. */
export function magnitude(s: Biquad, frequency: number, sampleRate: number): number {
  const w = (2 * Math.PI * frequency) / sampleRate;
  const c1 = Math.cos(w);
  const s1 = Math.sin(w);
  const c2 = Math.cos(2 * w);
  const s2 = Math.sin(2 * w);
  const nr = s.b0 + s.b1 * c1 + s.b2 * c2;
  const ni = -(s.b1 * s1 + s.b2 * s2);
  const dr = 1 + s.a1 * c1 + s.a2 * c2;
  const di = -(s.a1 * s1 + s.a2 * s2);
  return Math.sqrt((nr * nr + ni * ni) / (dr * dr + di * di));
}

/** Magnitude in dB of a cascade at `frequency` Hz. */
export function cascadeDb(sections: readonly Biquad[], frequency: number, sampleRate: number) {
  let g = 1;
  for (const s of sections) g *= magnitude(s, frequency, sampleRate);
  return 20 * Math.log10(g);
}

/**
 * A cascade with its own state, run one sample at a time. Transposed direct
 * form II in double precision: the 20.6 Hz poles sit very close to z = 1 at
 * 48 kHz and single precision is not enough for them.
 */
export class Cascade {
  private readonly c: Float64Array;
  private readonly z: Float64Array;
  private readonly n: number;

  constructor(sections: readonly Biquad[]) {
    this.n = sections.length;
    this.c = new Float64Array(this.n * 5);
    this.z = new Float64Array(this.n * 2);
    sections.forEach((s, i) => {
      this.c.set([s.b0, s.b1, s.b2, s.a1, s.a2], i * 5);
    });
  }

  step(x: number): number {
    const c = this.c;
    const z = this.z;
    let v = x;
    for (let i = 0; i < this.n; i++) {
      const k = i * 5;
      const j = i * 2;
      const y = (c[k] as number) * v + (z[j] as number);
      z[j] = (c[k + 1] as number) * v - (c[k + 3] as number) * y + (z[j + 1] as number);
      z[j + 1] = (c[k + 2] as number) * v - (c[k + 4] as number) * y;
      v = y;
    }
    return v;
  }
}
