import { BandAnalyser } from './bands.ts';
import { Cascade } from './biquad.ts';
import { aWeighting, cWeighting } from './weighting.ts';

/**
 * Levels in this file are in dB relative to digital full scale, written
 * dBFS: 10 log10 of the mean square of samples in the range -1..1. A
 * full-scale sine reads -3.01 dBFS. None of it is sound pressure.
 */

/** Anything quieter is reported as this. Keeps -Infinity out of JSON. */
export const FLOOR_DB = -120;
/** Time constant F (fast), IEC 61672-1. */
export const FAST_SECONDS = 0.125;
/** The fast detector and the filters need time to settle before percentiles mean anything. */
export const SETTLE_SECONDS = 0.5;
/** A sample this close to full scale is counted as clipped. */
export const CLIP_THRESHOLD = 0.999;

const HIST_MIN = -140;
const HIST_STEP = 0.1;
const HIST_BINS = 1500;

export function toDb(meanSquare: number): number {
  if (!(meanSquare > 0)) return FLOOR_DB;
  return Math.max(FLOOR_DB, 10 * Math.log10(meanSquare));
}

const round1 = (x: number): number => Math.round(x * 10) / 10;

export interface BandLevel {
  /** Nominal octave-band mid frequency, Hz. */
  hz: number;
  /** Unweighted band Leq, dBFS. */
  leq: number;
}

export interface LevelSummary {
  sampleRate: number;
  /** Seconds of audio actually metered. */
  seconds: number;
  /** A-weighted equivalent continuous level over the whole recording, dBFS. */
  leqA: number;
  /** C-weighted, dBFS. */
  leqC: number;
  /** Unweighted (Z) after a 5 Hz DC blocker, dBFS. */
  leqZ: number;
  /** Maximum A-weighted level with fast (125 ms) time weighting, dBFS. */
  lafMax: number;
  /** A-weighted fast level exceeded 10%, 50% and 90% of the time, dBFS. Null under one second. */
  l10: number | null;
  l50: number | null;
  l90: number | null;
  /** Largest sample magnitude, dBFS (0 is full scale). */
  peak: number;
  clippedSamples: number;
  /** Octave-band Leq, unweighted. Empty if shorter than one analysis frame. */
  bands: BandLevel[];
  /** One point per whole second: LAeq,1s and LCeq,1s in dBFS. */
  trace: { a: number[]; c: number[] };
}

export interface LiveLevel {
  seconds: number;
  /** Current fast A-weighted level, dBFS. */
  laf: number;
  /** LAeq so far, dBFS. */
  leqA: number;
  /** Samples at full scale since the last call to live(). */
  clippedSince: number;
}

/**
 * The whole measurement. Feed it mono samples in any block size, read the
 * summary at the end. It keeps no audio: only running sums, a histogram and
 * one pair of numbers per second.
 */
export class LevelMeter {
  readonly sampleRate: number;
  private readonly a: Cascade;
  private readonly c: Cascade;
  private readonly bands: BandAnalyser;
  private readonly fastAlpha: number;
  private readonly dcAlpha: number;
  private readonly settleSamples: number;
  private readonly histStride: number;
  private readonly hist = new Uint32Array(HIST_BINS);
  private histCount = 0;
  private n = 0;
  private sumA = 0;
  private sumC = 0;
  private sumZ = 0;
  private secA = 0;
  private secC = 0;
  private secN = 0;
  private fast = 0;
  private fastMax = 0;
  private dc = 0;
  private peak = 0;
  private clipped = 0;
  private clippedReported = 0;
  private readonly traceA: number[] = [];
  private readonly traceC: number[] = [];
  private readonly maxTrace: number;

  constructor(sampleRate: number, options: { maxTraceSeconds?: number } = {}) {
    this.sampleRate = sampleRate;
    this.a = new Cascade(aWeighting(sampleRate));
    this.c = new Cascade(cWeighting(sampleRate));
    this.bands = new BandAnalyser(sampleRate);
    this.fastAlpha = 1 - Math.exp(-1 / (sampleRate * FAST_SECONDS));
    this.dcAlpha = 1 - Math.exp((-2 * Math.PI * 5) / sampleRate);
    this.settleSamples = Math.round(sampleRate * SETTLE_SECONDS);
    this.histStride = Math.max(1, Math.round(sampleRate / 100));
    this.maxTrace = options.maxTraceSeconds ?? 4 * 3600;
  }

  process(block: Float32Array | Float64Array): void {
    const rate = this.sampleRate;
    for (let i = 0; i < block.length; i++) {
      let x = block[i] as number;
      // A NaN would poison every running sum. Treat it as silence.
      if (x !== x) x = 0;
      const mag = x < 0 ? -x : x;
      if (mag > this.peak) this.peak = mag;
      if (mag >= CLIP_THRESHOLD) this.clipped++;

      this.dc += this.dcAlpha * (x - this.dc);
      const z = x - this.dc;
      const ya = this.a.step(x);
      const yc = this.c.step(x);
      const a2 = ya * ya;
      const c2 = yc * yc;
      this.sumA += a2;
      this.sumC += c2;
      this.sumZ += z * z;
      this.secA += a2;
      this.secC += c2;
      this.fast += this.fastAlpha * (a2 - this.fast);
      this.bands.push(z);
      this.n++;

      if (this.n > this.settleSamples) {
        if (this.fast > this.fastMax) this.fastMax = this.fast;
        if (this.n % this.histStride === 0) {
          const bin = Math.floor((toDb(this.fast) - HIST_MIN) / HIST_STEP);
          const k = bin < 0 ? 0 : bin >= HIST_BINS ? HIST_BINS - 1 : bin;
          this.hist[k] = (this.hist[k] as number) + 1;
          this.histCount++;
        }
      }
      if (++this.secN === rate) {
        if (this.traceA.length < this.maxTrace) {
          this.traceA.push(round1(toDb(this.secA / rate)));
          this.traceC.push(round1(toDb(this.secC / rate)));
        }
        this.secA = 0;
        this.secC = 0;
        this.secN = 0;
      }
    }
  }

  /** The level exceeded `percent` of the time, from the histogram. */
  private exceeded(percent: number): number | null {
    if (this.histCount < 100) return null;
    const target = (percent / 100) * this.histCount;
    let above = 0;
    for (let k = HIST_BINS - 1; k >= 0; k--) {
      above += this.hist[k] as number;
      if (above >= target) return round1(HIST_MIN + (k + 0.5) * HIST_STEP);
    }
    return round1(HIST_MIN);
  }

  live(): LiveLevel {
    const since = this.clipped - this.clippedReported;
    this.clippedReported = this.clipped;
    return {
      seconds: this.n / this.sampleRate,
      laf: round1(toDb(this.fast)),
      leqA: round1(toDb(this.n > 0 ? this.sumA / this.n : 0)),
      clippedSince: since,
    };
  }

  summary(): LevelSummary {
    const n = Math.max(1, this.n);
    const ms = this.bands.meanSquares();
    // Under half a second nothing has settled. Report the running value so a
    // very short recording still has a maximum.
    const fastMax = this.n > this.settleSamples ? this.fastMax : this.fast;
    return {
      sampleRate: this.sampleRate,
      seconds: Math.round((this.n / this.sampleRate) * 1000) / 1000,
      leqA: round1(toDb(this.sumA / n)),
      leqC: round1(toDb(this.sumC / n)),
      leqZ: round1(toDb(this.sumZ / n)),
      lafMax: round1(toDb(fastMax)),
      l10: this.exceeded(10),
      l50: this.exceeded(50),
      l90: this.exceeded(90),
      peak: round1(toDb(this.peak * this.peak)),
      clippedSamples: this.clipped,
      bands:
        ms === null
          ? []
          : this.bands.bands.map((band, i) => ({
              hz: band.nominal,
              leq: round1(toDb(ms[i] as number)),
            })),
      trace: { a: this.traceA.slice(), c: this.traceC.slice() },
    };
  }
}
