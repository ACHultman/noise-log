import { CATEGORIES, type Category } from '../src/core/model.ts';
import type { Row } from '../src/core/crowd/aggregate.ts';
import { DAY_PARTS, type DayPart } from '../src/core/crowd/record.ts';

/**
 * A made-up city for testing the statistics.
 *
 * Every number in PARAMETERS is an assumption, not a measurement. Nobody has
 * measured how often Vancouver households hear a disturbance, how many of
 * those they would log, or how phones differ in a browser. The simulation
 * cannot say what a real map would show. It can say how an estimator behaves
 * when the truth is known: how many contributors it needs, how far one
 * contributor can move it, and what self-selection does to it.
 */

export interface Parameters {
  areas: number;
  /** Households simulated per area. Contributors are drawn from these. */
  households: number;
  /** Disturbances a middling household hears per week: the median across areas, and the spread (sd of the log). */
  rateMedian: number;
  rateSpread: number;
  /** How much households in one area differ in what reaches them (sd of the log). */
  exposureSpread: number;
  /** Dirichlet weights for when disturbances happen, in DAY_PARTS order. Areas differ. */
  dayPartWeights: [number, number, number, number];
  /** How alike households in one area are in when they are disturbed. Higher is more alike. */
  dayPartAgreement: number;
  /** Share of heard disturbances a contributor logs: Beta(a, b). */
  reporting: [number, number];
  /** Contributors log night disturbances this many times as readily (median), with this spread. */
  nightReportingMedian: number;
  nightReportingSpread: number;
  /** A night disturbance counts this many times a daytime one towards deciding to use the app. */
  nightAnnoyance: number;
  /** Mean and sd of how far, in dB, a disturbance stands above the room, by area and part of day. */
  levelMean: number;
  levelSpread: number;
  /** Event-to-event sd at one household, dB. */
  levelNoise: number;
  /** Room ambient, dB(A): mean and sd. */
  ambient: [number, number];
  /** Microphone self-noise, dB(A): mean and sd. */
  floor: [number, number];
  /** Share of phones that compress level differences, and the slope they apply. */
  compressing: number;
  compression: number;
}

export const PARAMETERS: Parameters = {
  areas: 22,
  households: 1500,
  rateMedian: 1.5,
  rateSpread: 0.6,
  exposureSpread: 0.8,
  dayPartWeights: [3, 2, 3, 4],
  dayPartAgreement: 8,
  reporting: [2, 3],
  nightReportingMedian: 1.3,
  nightReportingSpread: 0.3,
  nightAnnoyance: 3,
  levelMean: 15,
  levelSpread: 5,
  levelNoise: 4,
  ambient: [33, 5],
  floor: [28, 4],
  compressing: 0.2,
  compression: 0.6,
};

/** A harsher world: households differ more, and people log less. */
export const HARSH: Parameters = {
  ...PARAMETERS,
  exposureSpread: 1.2,
  dayPartAgreement: 3,
  reporting: [1, 4],
  nightReportingSpread: 0.5,
};

export const WEEKS = 30 / 7;

/* Random numbers, seeded, so every run prints the same tables. */

export class Random {
  #state: number;
  constructor(seed: number) {
    this.#state = seed >>> 0;
  }
  next(): number {
    // mulberry32
    this.#state = (this.#state + 0x6d2b79f5) >>> 0;
    let t = this.#state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  normal(mean = 0, sd = 1): number {
    const u = Math.max(this.next(), 1e-12);
    return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * this.next());
  }
  logNormal(median: number, spread: number): number {
    return median * Math.exp(this.normal(0, spread));
  }
  gamma(shape: number): number {
    if (shape < 1) return this.gamma(shape + 1) * Math.pow(Math.max(this.next(), 1e-12), 1 / shape);
    const d = shape - 1 / 3;
    const c = 1 / Math.sqrt(9 * d);
    for (;;) {
      const x = this.normal();
      const v = (1 + c * x) ** 3;
      if (v <= 0) continue;
      const u = this.next();
      if (Math.log(Math.max(u, 1e-12)) < 0.5 * x * x + d - d * v + d * Math.log(v)) return d * v;
    }
  }
  beta(a: number, b: number): number {
    const x = this.gamma(a);
    return x / (x + this.gamma(b));
  }
  dirichlet(weights: readonly number[]): number[] {
    const g = weights.map((w) => this.gamma(w));
    const sum = g.reduce((s, v) => s + v, 0);
    return g.map((v) => v / sum);
  }
  poisson(mean: number): number {
    if (mean > 40) return Math.max(0, Math.round(this.normal(mean, Math.sqrt(mean))));
    const limit = Math.exp(-mean);
    let k = 0;
    let p = this.next();
    while (p > limit) {
      k++;
      p *= this.next();
    }
    return k;
  }
  binomial(n: number, p: number): number {
    let k = 0;
    for (let i = 0; i < n; i++) if (this.next() < p) k++;
    return k;
  }
  pick(weights: readonly number[]): number {
    let r = this.next() * weights.reduce((s, v) => s + v, 0);
    for (let i = 0; i < weights.length; i++) {
      r -= weights[i] as number;
      if (r <= 0) return i;
    }
    return weights.length - 1;
  }
}

export interface Household {
  /** Disturbances heard in a month, by part of day. */
  heard: number[];
  /** Of those, the ones logged. */
  logged: number[];
  /** How much the household is bothered: what drives it to use the app. */
  annoyance: number;
  ambient: number;
  floor: number;
  slope: number;
  /** dB added to every disturbance here: nearer the source, or further. */
  nearness: number;
}

export interface Area {
  /** Mean disturbances heard per household per week, over every household. */
  trueRate: number;
  /** Share of all heard disturbances that fall at night, over every household. */
  trueNightShare: number;
  /** How far a disturbance stands above the room, dB, by part of day, before any phone. */
  level: number[];
  categoryMix: number[];
  weekendShare: number;
  households: Household[];
}

const NIGHT = DAY_PARTS.indexOf('night');

export function makeArea(random: Random, p: Parameters): Area {
  const rate = random.logNormal(p.rateMedian, p.rateSpread);
  const mix = random.dirichlet(p.dayPartWeights);
  const level = DAY_PARTS.map(() => Math.max(3, random.normal(p.levelMean, p.levelSpread)));
  const categoryMix = random.dirichlet(CATEGORIES.map((_, i) => (i < 4 ? 2 : 0.7)));
  const weekendShare = random.beta(4, 8);
  const households: Household[] = [];
  let heardAll = 0;
  let heardNight = 0;
  for (let h = 0; h < p.households; h++) {
    const exposure = random.logNormal(1, p.exposureSpread);
    const own = random.dirichlet(mix.map((m) => m * p.dayPartAgreement + 0.05));
    const reporting = random.beta(p.reporting[0], p.reporting[1]);
    const night = random.logNormal(p.nightReportingMedian, p.nightReportingSpread);
    const heard = own.map((share) => random.poisson(rate * exposure * share * WEEKS));
    const logged = heard.map((n, i) =>
      random.binomial(n, Math.min(1, reporting * (i === NIGHT ? night : 1))),
    );
    heardAll += heard.reduce((s, v) => s + v, 0);
    heardNight += heard[NIGHT] as number;
    households.push({
      heard,
      logged,
      annoyance: heard.reduce((s, v, i) => s + v * (i === NIGHT ? p.nightAnnoyance : 1), 0),
      ambient: random.normal(p.ambient[0], p.ambient[1]),
      floor: random.normal(p.floor[0], p.floor[1]),
      slope: random.next() < p.compressing ? p.compression : 1,
      nearness: 5 * Math.log10(exposure),
    });
  }
  return {
    trueRate: heardAll / p.households / WEEKS,
    trueNightShare: heardAll === 0 ? 0 : heardNight / heardAll,
    level,
    categoryMix,
    weekendShare,
    households,
  };
}

/**
 * Draw `n` contributors who logged at least one thing this month.
 * selection 0: any household is equally likely to be using the app.
 * selection 1: a household's chance is proportional to how bothered it is.
 */
export function drawContributors(
  random: Random,
  area: Area,
  n: number,
  selection: number,
): Household[] {
  const pool = area.households.filter((h) => h.logged.some((v) => v > 0));
  const weights = pool.map((h) => Math.pow(Math.max(h.annoyance, 0.01), selection));
  const chosen: Household[] = [];
  for (let i = 0; i < n && pool.length > 0; i++) {
    const index = random.pick(weights);
    chosen.push(pool[index] as Household);
    pool.splice(index, 1);
    weights.splice(index, 1);
  }
  return chosen;
}

/** The rows a contributor would send for the month, capped as the backend caps them. */
export function rowsOf(
  random: Random,
  area: Area,
  household: Household,
  device: string,
  cap: number,
): Row[] {
  const rows: Row[] = [];
  household.logged.forEach((count, part) => {
    for (let i = 0; i < count; i++) {
      rows.push({
        device,
        dayPart: DAY_PARTS[part] as DayPart,
        dayType: random.next() < area.weekendShare ? 'weekend' : 'weekday',
        category: CATEGORIES[random.pick(area.categoryMix)] as Category,
        length:
          (['under-5-min', '5-to-60-min', 'over-1-h'] as const)[random.pick([3, 5, 2])] ??
          'over-1-h',
        measured: random.next() < 0.6,
      });
    }
  });
  // A contributor over the cap keeps a random sixty, as if the rest had been refused.
  for (let i = rows.length - 1; i > 0; i--) {
    const j = Math.floor(random.next() * (i + 1));
    [rows[i], rows[j]] = [rows[j] as Row, rows[i] as Row];
  }
  return rows.slice(0, cap);
}

const power = (db: number): number => Math.pow(10, db / 10);
const decibels = (p: number): number => 10 * Math.log10(p);

/**
 * What the app would show for one disturbance on one phone: whole dB above
 * that phone's own quiet baseline. The microphone's self-noise is added to
 * both readings, so a noisy microphone in a quiet room shrinks the difference.
 */
export function measuredAbove(
  random: Random,
  area: Area,
  household: Household,
  part: number,
  p: Parameters,
): number {
  const above = Math.max(
    0,
    (area.level[part] as number) + household.nearness + random.normal(0, p.levelNoise),
  );
  const loud = decibels(power(household.ambient + above) + power(household.floor));
  const quiet = decibels(power(household.ambient) + power(household.floor));
  return Math.round(household.slope * (loud - quiet));
}

export function spearman(a: readonly number[], b: readonly number[]): number {
  const rank = (values: readonly number[]): number[] => {
    const order = values.map((v, i) => [v, i] as const).sort((x, y) => x[0] - y[0]);
    const ranks = new Array<number>(values.length).fill(0);
    let i = 0;
    while (i < order.length) {
      let j = i;
      while (
        j + 1 < order.length &&
        (order[j + 1] as (typeof order)[0])[0] === (order[i] as (typeof order)[0])[0]
      )
        j++;
      for (let k = i; k <= j; k++) ranks[(order[k] as (typeof order)[0])[1]] = (i + j) / 2 + 1;
      i = j + 1;
    }
    return ranks;
  };
  const ra = rank(a);
  const rb = rank(b);
  const mean = (v: readonly number[]): number => v.reduce((s, x) => s + x, 0) / v.length;
  const ma = mean(ra);
  const mb = mean(rb);
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < ra.length; i++) {
    const x = (ra[i] as number) - ma;
    const y = (rb[i] as number) - mb;
    num += x * y;
    da += x * x;
    db += y * y;
  }
  return da === 0 || db === 0 ? 0 : num / Math.sqrt(da * db);
}

export function quantile(values: readonly number[], q: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 0) return 0;
  const position = (sorted.length - 1) * q;
  const low = Math.floor(position);
  const high = Math.ceil(position);
  return (
    (sorted[low] as number) +
    ((sorted[high] as number) - (sorted[low] as number)) * (position - low)
  );
}
