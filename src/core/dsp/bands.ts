import { Fft } from './fft.ts';

/**
 * Octave bands, IEC 61260-1 base-10 definition: mid-band frequencies
 * 1000 * 10^(3n/10) Hz, band edges a factor 10^(3/20) either side.
 */
export const OCTAVE_NOMINAL = [31.5, 63, 125, 250, 500, 1000, 2000, 4000, 8000] as const;

export interface BandEdges {
  /** Nominal mid-band frequency in Hz, the label on the axis. */
  readonly nominal: number;
  readonly centre: number;
  readonly low: number;
  readonly high: number;
}

export function octaveBands(sampleRate: number): BandEdges[] {
  const g = 10 ** (3 / 20);
  const bands: BandEdges[] = [];
  OCTAVE_NOMINAL.forEach((nominal, i) => {
    const centre = 1000 * 10 ** ((3 * (i - 5)) / 10);
    const band = { nominal, centre, low: centre / g, high: centre * g };
    // Only bands that fit under Nyquist with a little room.
    if (band.high <= 0.48 * sampleRate) bands.push(band);
  });
  return bands;
}

/** The FFT length used at a sample rate: about 170 ms, a power of two. */
export function fftSizeFor(sampleRate: number): number {
  return 2 ** Math.ceil(Math.log2(sampleRate * 0.17));
}

/**
 * Mean-square level per octave band, averaged over the whole signal.
 *
 * Hann-windowed frames with 50% overlap. Each frame's one-sided power
 * spectrum is scaled so that the sum over all bins is the frame's mean
 * square, then bins are shared out to bands by how much of the bin's width
 * lies inside the band. Averaging over frames gives the band Leq.
 */
export class BandAnalyser {
  readonly bands: readonly BandEdges[];
  readonly size: number;
  private readonly fft: Fft;
  private readonly window: Float64Array;
  private readonly frame: Float64Array;
  private readonly windowed: Float64Array;
  private readonly spectrum: Float64Array;
  private readonly sums: Float64Array;
  /** For each band: first bin, last bin and the weights of the bins between. */
  private readonly map: { first: number; weights: Float64Array }[];
  private readonly norm: number;
  private fill = 0;
  private frames = 0;

  constructor(sampleRate: number) {
    this.size = fftSizeFor(sampleRate);
    this.bands = octaveBands(sampleRate);
    this.fft = new Fft(this.size);
    this.window = new Float64Array(this.size);
    let w2 = 0;
    for (let i = 0; i < this.size; i++) {
      const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / this.size);
      this.window[i] = w;
      w2 += w * w;
    }
    // One-sided: every bin except DC and Nyquist stands for two.
    this.norm = 2 / (this.size * w2);
    this.frame = new Float64Array(this.size);
    this.windowed = new Float64Array(this.size);
    this.spectrum = new Float64Array(this.size / 2 + 1);
    this.sums = new Float64Array(this.bands.length);
    const df = sampleRate / this.size;
    this.map = this.bands.map((band) => {
      const first = Math.max(1, Math.floor(band.low / df + 0.5));
      const last = Math.min(this.size / 2 - 1, Math.floor(band.high / df + 0.5));
      const weights = new Float64Array(Math.max(0, last - first + 1));
      for (let k = first; k <= last; k++) {
        const lo = Math.max(band.low, (k - 0.5) * df);
        const hi = Math.min(band.high, (k + 0.5) * df);
        weights[k - first] = Math.max(0, hi - lo) / df;
      }
      return { first, weights };
    });
  }

  push(x: number): void {
    this.frame[this.fill++] = x;
    if (this.fill === this.size) {
      this.analyse();
      this.frame.copyWithin(0, this.size / 2);
      this.fill = this.size / 2;
    }
  }

  private analyse(): void {
    for (let i = 0; i < this.size; i++) {
      this.windowed[i] = (this.frame[i] as number) * (this.window[i] as number);
    }
    this.fft.power(this.windowed, this.spectrum);
    this.map.forEach(({ first, weights }, b) => {
      let sum = 0;
      for (let i = 0; i < weights.length; i++) {
        sum += (this.spectrum[first + i] as number) * (weights[i] as number);
      }
      this.sums[b] = (this.sums[b] as number) + sum * this.norm;
    });
    this.frames++;
  }

  /** Mean square per band, or null if the signal was shorter than one frame. */
  meanSquares(): number[] | null {
    if (this.frames === 0) return null;
    return Array.from(this.sums, (s) => s / this.frames);
  }
}
