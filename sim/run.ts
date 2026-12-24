// The crowd-map simulation. Run: node sim/run.ts
// Writes sim/results.json and docs/crowd-map-simulation.md. Both are checked in, and
// CI fails if a run does not reproduce them.
import { writeFileSync } from 'node:fs';

import {
  AREA_MIN,
  K,
  TRIM,
  aggregateArea,
  median,
  shares,
  type Row,
  type ShareEstimator,
} from '../src/core/crowd/aggregate.ts';
import { DAY_PARTS, LIMITS, RETENTION_DAYS } from '../src/core/crowd/record.ts';
import { CATEGORIES } from '../src/core/model.ts';
import {
  HARSH,
  PARAMETERS,
  Random,
  WEEKS,
  drawContributors,
  makeArea,
  measuredAbove,
  quantile,
  rowsOf,
  spearman,
  type Area,
  type Household,
  type Parameters,
} from './model.ts';

const ESTIMATORS: ShareEstimator[] = ['pooled', 'device-mean', 'device-trimmed'];
const CITIES = 20;
const DRAWS = 10;
const mean = (v: readonly number[]): number =>
  v.length === 0 ? 0 : v.reduce((s, x) => s + x, 0) / v.length;
const round = (v: number, digits = 1): number => Number(v.toFixed(digits));
const perEstimator = <T>(make: () => T): Record<ShareEstimator, T> => ({
  pooled: make(),
  'device-mean': make(),
  'device-trimmed': make(),
});

type DayPartCounts = Record<(typeof DAY_PARTS)[number], number>;

function dayPartCounts(rows: readonly Row[]): DayPartCounts[] {
  const by = new Map<string, DayPartCounts>();
  for (const row of rows) {
    let c = by.get(row.device);
    if (c === undefined) {
      c = { night: 0, morning: 0, afternoon: 0, evening: 0 };
      by.set(row.device, c);
    }
    c[row.dayPart]++;
  }
  return [...by.values()];
}

function perDevice(rows: readonly Row[]): number[] {
  const by = new Map<string, number>();
  for (const row of rows) by.set(row.device, (by.get(row.device) ?? 0) + 1);
  return [...by.values()];
}

function contributorsRows(random: Random, area: Area, n: number, selection: number): Row[] {
  return drawContributors(random, area, n, selection).flatMap((h, i) =>
    rowsOf(random, area, h, `d${i}`, LIMITS.perMonth),
  );
}

/* 1. How many contributors before a share or a rate means something. */

interface SizeResult {
  world: string;
  selection: number;
  contributors: number;
  nightShare: Record<
    ShareEstimator,
    { meanError: number; error90: number; bias: number; rankAgreement: number }
  >;
  rate: { rankAgreementMedian: number; rankAgreementMean: number; ratioToHeard: number };
}

function sizes(world: string, p: Parameters, seed: number): SizeResult[] {
  const random = new Random(seed);
  const out: SizeResult[] = [];
  const cities = Array.from({ length: CITIES }, () =>
    Array.from({ length: p.areas }, () => makeArea(random, p)),
  );
  // -1: every area has its own strength of selection, anywhere from none to strong.
  const strengths = cities.map((city) => city.map(() => random.next() * 1.5));
  for (const selection of [0, 1, -1]) {
    for (const n of [5, 10, 20, 50, 100]) {
      const errors = perEstimator<number[]>(() => []);
      const signed = perEstimator<number[]>(() => []);
      const agreement = perEstimator<number[]>(() => []);
      const rateMedian: number[] = [];
      const rateMean: number[] = [];
      const ratio: number[] = [];
      for (const [c, city] of cities.entries()) {
        for (let draw = 0; draw < DRAWS; draw++) {
          const estimates = perEstimator<number[]>(() => []);
          const medians: number[] = [];
          const means: number[] = [];
          for (const [a, area] of city.entries()) {
            const strength = selection === -1 ? (strengths[c]?.[a] ?? 0) : selection;
            const rows = contributorsRows(random, area, n, strength);
            const counts = dayPartCounts(rows);
            for (const e of ESTIMATORS) {
              const night = shares(counts, DAY_PARTS, e).night;
              estimates[e].push(night);
              errors[e].push(Math.abs(night - area.trueNightShare) * 100);
              signed[e].push((night - area.trueNightShare) * 100);
            }
            const each = perDevice(rows).map((c) => c / WEEKS);
            medians.push(median(each));
            means.push(mean(each));
            ratio.push(median(each) / area.trueRate);
          }
          const truthShare = city.map((a) => a.trueNightShare);
          const truthRate = city.map((a) => a.trueRate);
          for (const e of ESTIMATORS) agreement[e].push(spearman(estimates[e], truthShare));
          rateMedian.push(spearman(medians, truthRate));
          rateMean.push(spearman(means, truthRate));
        }
      }
      out.push({
        world,
        selection,
        contributors: n,
        nightShare: Object.fromEntries(
          ESTIMATORS.map((e) => [
            e,
            {
              meanError: round(mean(errors[e])),
              error90: round(quantile(errors[e], 0.9)),
              bias: round(mean(signed[e])),
              rankAgreement: round(median(agreement[e]), 2),
            },
          ]),
        ) as SizeResult['nightShare'],
        rate: {
          rankAgreementMedian: round(median(rateMedian), 2),
          rankAgreementMean: round(median(rateMean), 2),
          ratioToHeard: round(median(ratio), 2),
        },
      });
    }
  }
  return out;
}

/* 2. How far one contributor, or several acting together, can move a figure. */

interface InfluenceResult {
  honest: number;
  attackers: number;
  nightShift: Record<ShareEstimator, number>;
  perWeekShiftMedian: number;
  perWeekShiftMean: number;
}

function influence(seed: number): InfluenceResult[] {
  const random = new Random(seed);
  const areas = Array.from({ length: 200 }, () =>
    makeArea(random, { ...PARAMETERS, households: 600 }),
  );
  const out: InfluenceResult[] = [];
  for (const n of [AREA_MIN, 50]) {
    const base = areas.map((area) => contributorsRows(random, area, n, 1));
    for (const m of [1, 2, 4, 5, 8, 10, 20]) {
      const shift = perEstimator<number[]>(() => []);
      const perWeekMedian: number[] = [];
      const perWeekMean: number[] = [];
      for (const rows of base) {
        // Each attacker sends the most a pseudonym may hold, all of it music at night.
        const attack: Row[] = [];
        for (let a = 0; a < m; a++)
          for (let i = 0; i < LIMITS.perMonth; i++)
            attack.push({
              device: `x${a}`,
              dayPart: 'night',
              dayType: 'weekend',
              category: 'music',
              length: 'over-1-h',
              measured: true,
            });
        const both = [...rows, ...attack];
        for (const e of ESTIMATORS) {
          shift[e].push(
            (shares(dayPartCounts(both), DAY_PARTS, e).night -
              shares(dayPartCounts(rows), DAY_PARTS, e).night) *
              100,
          );
        }
        const before = perDevice(rows).map((c) => c / WEEKS);
        const after = perDevice(both).map((c) => c / WEEKS);
        perWeekMedian.push(median(after) - median(before));
        perWeekMean.push(mean(after) - mean(before));
      }
      out.push({
        honest: n,
        attackers: m,
        nightShift: Object.fromEntries(ESTIMATORS.map((e) => [e, round(mean(shift[e]))])) as Record<
          ShareEstimator,
          number
        >,
        perWeekShiftMedian: round(mean(perWeekMedian), 2),
        perWeekShiftMean: round(mean(perWeekMean), 2),
      });
    }
  }
  return out;
}

/* 3 and 4. Levels. */

interface Reading {
  part: number;
  above: number;
}

function readings(
  random: Random,
  area: Area,
  household: Household,
  count: number,
  p: Parameters,
): Reading[] {
  const weights = household.heard.map((v) => v + 0.5);
  return Array.from({ length: count }, () => {
    const part = random.pick(weights);
    return { part, above: measuredAbove(random, area, household, part, p) };
  });
}

/** For each reading, whether it is in the loudest third of its own phone's readings. */
function loudestThird(random: Random, list: readonly Reading[]): boolean[] {
  const order = list
    .map((r, i) => ({ i, key: r.above + random.next() * 1e-6 }))
    .sort((a, b) => a.key - b.key);
  const cut = Math.floor((list.length * 2) / 3);
  const top = new Array<boolean>(list.length).fill(false);
  order.forEach((o, position) => {
    if (position >= cut) top[o.i] = true;
  });
  return top;
}

interface BetweenResult {
  contributors: number;
  pooledMean: number;
  deviceMedian: number;
  rankWithinDevice: number;
}

interface PhoneSpread {
  trueAbove: number;
  p5: number;
  p50: number;
  p95: number;
}

function betweenAreas(seed: number): { table: BetweenResult[]; phones: PhoneSpread[] } {
  const random = new Random(seed);
  const p = PARAMETERS;
  const perDeviceReadings = 12;
  const cities = Array.from({ length: 5 }, () =>
    Array.from({ length: p.areas }, () => makeArea(random, { ...p, households: 600 })),
  );
  const table: BetweenResult[] = [];
  for (const n of [10, 30, 100]) {
    const a: number[] = [];
    const b: number[] = [];
    const c: number[] = [];
    for (const city of cities) {
      for (let draw = 0; draw < 20; draw++) {
        const truth: number[] = [];
        const pooled: number[] = [];
        const medians: number[] = [];
        const ranks: number[] = [];
        for (const area of city) {
          const heard = DAY_PARTS.map((_, i) =>
            area.households.reduce((s, h) => s + (h.heard[i] as number), 0),
          );
          const total = heard.reduce((s, v) => s + v, 0);
          truth.push(area.level.reduce((s, l, i) => s + (l * (heard[i] as number)) / total, 0));
          const devices = drawContributors(random, area, n, 1).map((h) =>
            readings(random, area, h, perDeviceReadings, p),
          );
          pooled.push(mean(devices.flat().map((r) => r.above)));
          medians.push(median(devices.map((d) => median(d.map((r) => r.above)))));
          ranks.push(
            mean(devices.map((d) => loudestThird(random, d).filter(Boolean).length / d.length)),
          );
        }
        a.push(spearman(pooled, truth));
        b.push(spearman(medians, truth));
        c.push(spearman(ranks, truth));
      }
    }
    table.push({
      contributors: n,
      pooledMean: round(median(a), 2),
      deviceMedian: round(median(b), 2),
      rankWithinDevice: round(median(c), 2),
    });
  }
  // The same disturbance on different phones in different rooms.
  const flat = cities[0]?.[0] as Area;
  const phones = [5, 10, 15, 20, 30].map((trueAbove) => {
    const seen = flat.households.map((h) =>
      measuredAbove(random, { ...flat, level: [trueAbove, 0, 0, 0] }, { ...h, nearness: 0 }, 0, {
        ...p,
        levelNoise: 0,
      }),
    );
    return {
      trueAbove,
      p5: quantile(seen, 0.05),
      p50: quantile(seen, 0.5),
      p95: quantile(seen, 0.95),
    };
  });
  return { table, phones };
}

interface WithinResult {
  contributors: number;
  readingsPerPhone: number;
  rankSign: number;
  rankAgreement: number;
  decibelSign: number;
  decibelAgreement: number;
}

function withinArea(seed: number): WithinResult[] {
  const random = new Random(seed);
  const p = PARAMETERS;
  const areas = Array.from({ length: 150 }, () => makeArea(random, { ...p, households: 400 }));
  const night = DAY_PARTS.indexOf('night');
  const truth = areas.map(
    (a) => (a.level[night] as number) - mean(a.level.filter((_, i) => i !== night)),
  );
  const out: WithinResult[] = [];
  for (const count of [6, 12, 24, 48]) {
    for (const n of [5, 10, 20, 50]) {
      const rank: number[] = [];
      const decibel: number[] = [];
      for (const area of areas) {
        const rankDiffs: number[] = [];
        const decibelDiffs: number[] = [];
        for (const h of drawContributors(random, area, n, 1)) {
          const list = readings(random, area, h, count, p);
          const top = loudestThird(random, list);
          const atNight = list.map((r) => r.part === night);
          if (!atNight.includes(true) || !atNight.includes(false)) continue;
          const share = (wanted: boolean): number =>
            mean(top.filter((_, i) => atNight[i] === wanted).map((t) => (t ? 1 : 0)));
          const level = (wanted: boolean): number =>
            mean(list.filter((_, i) => atNight[i] === wanted).map((r) => r.above));
          rankDiffs.push(share(true) - share(false));
          decibelDiffs.push(level(true) - level(false));
        }
        rank.push(mean(rankDiffs));
        decibel.push(mean(decibelDiffs));
      }
      const clear = truth.map((t, i) => ({ t, i })).filter((x) => Math.abs(x.t) >= 3);
      const signRate = (estimate: readonly number[]): number =>
        mean(clear.map((x) => (Math.sign(estimate[x.i] as number) === Math.sign(x.t) ? 1 : 0)));
      out.push({
        contributors: n,
        readingsPerPhone: count,
        rankSign: round(signRate(rank) * 100, 0),
        rankAgreement: round(spearman(rank, truth), 2),
        decibelSign: round(signRate(decibel) * 100, 0),
        decibelAgreement: round(spearman(decibel, truth), 2),
      });
    }
  }
  return out;
}

/* 5. How much of a breakdown survives the thresholds. */

interface ShownResult {
  contributors: number;
  dayPartsShown: number;
  categoriesShown: number;
  allDayParts: number;
}

function shown(seed: number): ShownResult[] {
  const random = new Random(seed);
  const areas = Array.from({ length: 200 }, () =>
    makeArea(random, { ...PARAMETERS, households: 800 }),
  );
  return [20, 30, 50, 100, 200].map((n) => {
    const cells = areas.map((area) => aggregateArea(contributorsRows(random, area, n, 1), 30));
    const count = (o: Record<string, number | null>): number =>
      Object.values(o).filter((v) => v !== null).length;
    return {
      contributors: n,
      dayPartsShown: round(mean(cells.map((c) => (c === null ? 0 : count(c.dayPart)))), 1),
      categoriesShown: round(mean(cells.map((c) => (c === null ? 0 : count(c.category)))), 1),
      allDayParts: round(
        mean(cells.map((c) => (c !== null && count(c.dayPart) === 4 ? 1 : 0))) * 100,
        0,
      ),
    };
  });
}

/* 6. What someone holding the stored rows could do with outside knowledge. */

interface LinkageResult {
  contributors: number;
  /** Percent of contributors whose month of rows is unlike every other contributor's. */
  uniqueMonth: number;
  /** Knowing one record a person sent: how many contributors have such a record (median), and how often only one does. */
  oneFactMedian: number;
  oneFactAlone: number;
  twoFactsMedian: number;
  twoFactsAlone: number;
}

function linkage(seed: number): LinkageResult[] {
  const random = new Random(seed);
  const kind = (r: Row): string =>
    `${r.dayType}|${r.dayPart}|${r.category}|${r.length}|${String(r.measured)}`;
  return [20, 50, 200, 1000].map((n) => {
    const unique: number[] = [];
    const one: number[] = [];
    const two: number[] = [];
    for (let trial = 0; trial < 60; trial++) {
      const area = makeArea(random, { ...PARAMETERS, households: Math.max(800, n * 4) });
      const groups = new Map<string, Row[]>();
      for (const row of contributorsRows(random, area, n, 1)) {
        const list = groups.get(row.device);
        if (list === undefined) groups.set(row.device, [row]);
        else list.push(row);
      }
      const devices = [...groups.values()];
      const signatures = devices.map((rows) => rows.map(kind).sort().join(';'));
      const seen = new Map<string, number>();
      for (const sig of signatures) seen.set(sig, (seen.get(sig) ?? 0) + 1);
      unique.push(signatures.filter((sig) => seen.get(sig) === 1).length / devices.length);
      const kinds = devices.map((rows) => new Set(rows.map(kind)));
      for (let pick = 0; pick < 20; pick++) {
        const target = devices[Math.floor(random.next() * devices.length)] as Row[];
        const first = kind(target[Math.floor(random.next() * target.length)] as Row);
        one.push(kinds.filter((k) => k.has(first)).length);
        const others = [...new Set(target.map(kind))].filter((k) => k !== first);
        if (others.length > 0) {
          const second = others[Math.floor(random.next() * others.length)] as string;
          two.push(kinds.filter((k) => k.has(first) && k.has(second)).length);
        }
      }
    }
    const alone = (v: readonly number[]): number =>
      round(mean(v.map((x) => (x === 1 ? 1 : 0))) * 100, 0);
    return {
      contributors: n,
      uniqueMonth: round(mean(unique) * 100, 0),
      oneFactMedian: quantile(one, 0.5),
      oneFactAlone: alone(one),
      twoFactsMedian: quantile(two, 0.5),
      twoFactsAlone: alone(two),
    };
  });
}

const results = {
  note: 'Every figure comes from invented households. See sim/model.ts for the assumptions.',
  constants: { K, AREA_MIN, TRIM, perMonthCap: LIMITS.perMonth },
  parameters: { assumed: PARAMETERS, harsh: HARSH },
  sizes: [...sizes('assumed', PARAMETERS, 20261224), ...sizes('harsh', HARSH, 20261225)],
  influence: influence(7),
  levels: betweenAreas(11),
  withinArea: withinArea(13),
  shown: shown(17),
  linkage: linkage(19),
};

/* The write-up. */

const table = (head: string[], rows: (string | number)[][]): string =>
  [
    `| ${head.join(' | ')} |`,
    `| ${head.map(() => '---').join(' | ')} |`,
    ...rows.map((r) => `| ${r.join(' | ')} |`),
  ].join('\n');

const plus = (v: number): string => `${v > 0 ? '+' : ''}${v}`;

const sizeTable = (world: string, selection: number): string =>
  table(
    [
      'Contributors',
      'Pooled: typical error',
      'Trimmed: typical error',
      'Per contributor: typical error',
      'Per contributor: 9 in 10 within',
      'Per contributor: bias',
      'Per contributor: rank agreement',
    ],
    results.sizes
      .filter((r) => r.world === world && r.selection === selection)
      .map((r) => [
        r.contributors,
        `${r.nightShare.pooled.meanError} pts`,
        `${r.nightShare['device-trimmed'].meanError} pts`,
        `${r.nightShare['device-mean'].meanError} pts`,
        `${r.nightShare['device-mean'].error90} pts`,
        `${plus(r.nightShare['device-mean'].bias)} pts`,
        r.nightShare['device-mean'].rankAgreement,
      ]),
  );

const rateTable = (world: string): string =>
  table(
    [
      'Contributors',
      'Who uses the app',
      'Rank agreement, median per contributor',
      'Rank agreement, mean per contributor',
      'Logged per contributor ÷ heard per household',
    ],
    results.sizes
      .filter((r) => r.world === world)
      .map((r) => [
        r.contributors,
        r.selection === 0 ? 'anyone' : r.selection === 1 ? 'the bothered' : 'differs by area',
        r.rate.rankAgreementMedian,
        r.rate.rankAgreementMean,
        r.rate.ratioToHeard,
      ]),
  );

const at = (world: string, n: number): SizeResult['nightShare']['pooled'] | undefined =>
  results.sizes.find((r) => r.world === world && r.selection === 1 && r.contributors === n)
    ?.nightShare['device-mean'];

const doc = `# Crowd map: what the simulation found

Generated by \`node sim/run.ts\`. Do not edit by hand; CI checks that a run reproduces this file. The raw figures are in [sim/results.json](../sim/results.json), the model in [sim/model.ts](../sim/model.ts), and the estimators under test are the ones the backend would run, in [src/core/crowd/aggregate.ts](../src/core/crowd/aggregate.ts).

## What this is and is not

Every household here is invented. Nobody has measured how often Vancouver households hear a disturbance, what share of those they would log, or how phones in a browser differ. The assumptions are in \`PARAMETERS\` in the model file and are guesses: a middling household hears ${PARAMETERS.rateMedian} disturbances a week, logs about ${Math.round((PARAMETERS.reporting[0] / (PARAMETERS.reporting[0] + PARAMETERS.reporting[1])) * 100)} percent of them, and is ${PARAMETERS.nightReportingMedian} times as ready to log one at night. A second, harsher world (households differ more, people log less) is run beside it to see which conclusions depend on the guesses.

So this cannot say what a real map would show. It can say how each estimator behaves when the truth is known, which is the only setting in which an estimator can be checked at all.

"Who uses the app" has two settings. **Anyone**: every household that logged something is equally likely to be a contributor. **The bothered**: a household's chance is proportional to how disturbed it is, with a night disturbance counting ${PARAMETERS.nightAnnoyance} times a daytime one. The second is the realistic one.

## 1. The share of reports at night

The truth is the share of all disturbances heard in an area, by every household, that fall between 10 pm and 7 am. Three estimates of it from the contributors' records: **pooled** (night records over all records), **per contributor** (each contributor's own share, averaged; this is what the backend publishes), and **trimmed** (the same after dropping the top and bottom ${TRIM * 100} percent of contributors, then scaled to sum to 100). Errors are in percentage points. Rank agreement is Spearman's correlation between the estimates and the truth across the 22 areas: 1 is the same order, 0 is no relation.

Assumed world, contributors drawn from the bothered:

${sizeTable('assumed', 1)}

Assumed world, contributors drawn from anyone:

${sizeTable('assumed', 0)}

Harsher world, contributors drawn from the bothered:

${sizeTable('harsh', 1)}

Reading it:

- With 5 contributors the figure is mostly noise. At ${AREA_MIN} the per-contributor estimate is typically within ${at('assumed', AREA_MIN)?.meanError} points in the assumed world and ${at('harsh', AREA_MIN)?.meanError} in the harsh one, and nine times in ten within ${at('assumed', AREA_MIN)?.error90} and ${at('harsh', AREA_MIN)?.error90}. That is the reason nothing is published for an area below ${AREA_MIN} contributors, and the reason shares are rounded to 5 points: finer would claim precision that is not there.
- **Trimming made it worse.** I expected a trimmed mean to be the robust choice. It is less accurate at every size here. A contributor with three records has shares like 0, 33, 67 or 100 percent, so the per-contributor shares pile up at the ends; trimming cuts away real contributors and pushes the largest part of the day up. Section 3 shows it does not resist manipulation better either. The plain per-contributor average is what the backend uses.
- More contributors shrink the scatter but not the **bias**. The bias column is the average gap between estimate and truth, and it does not go to zero however many people contribute. It comes from who contributes and what they choose to log, and no estimator removes it.
- So the supportable sentence is "of the reports contributors shared, about 40 percent were at night", and never "40 percent of the noise here is at night".

## 2. Reports per contributor

The truth is the mean number of disturbances heard per household per week, over every household in the area. The estimate is records per contributor per week.

${rateTable('assumed')}

- The last column is the estimate divided by the truth. It changes with who uses the app and nothing else. A rate per contributor is therefore not a rate of noise.
- When every area has the same kind of contributor, the order of areas is recovered well. That is an artefact of the model being fair to every area. In the rows marked "differs by area", where the app has reached the most bothered households in some areas and a cross-section in others, the agreement drops, and nothing in the data says which kind of area is which. A real pilot recruits through whoever hears of it, so that is the case to plan for. Areas should not be ranked by this figure. It is worth showing as a description of the contributions ("a typical contributor shared about 2 reports a week") and nothing more.
- Contributor counts are not simulated as a measure of anything: how many people in an area use the app measures who heard of it.

## 3. What one contributor, or several together, can do to a figure

An area with honest contributors, plus attackers who each send the most one pseudonym may hold in a month (${LIMITS.perMonth} records), all "music, at night". The shift in the night share, in percentage points, and in records per contributor per week:

${table(
  [
    'Honest',
    'Attackers',
    'Pooled share',
    'Per-contributor share',
    'Trimmed share',
    'Per week, median',
    'Per week, mean',
  ],
  results.influence.map((r) => [
    r.honest,
    r.attackers,
    `${plus(r.nightShift.pooled)} pts`,
    `${plus(r.nightShift['device-mean'])} pts`,
    `${plus(r.nightShift['device-trimmed'])} pts`,
    plus(r.perWeekShiftMedian),
    plus(r.perWeekShiftMean),
  ]),
)}

- A pooled share is moved a long way by one device. That rules it out.
- The per-contributor share moves by at most m/(n+m) for m attackers among n honest contributors: 1 in 21 is under 5 points, 5 in 25 is at most 20. That bound is arithmetic, holds whatever the attackers send, and is what the backend's attack tests check.
- Trimming does not improve on it. One attacker moves the trimmed share as far, and several move it further, because trimming also discards honest contributors from the other end.
- The median of records per contributor moves far less than the mean.
- At the minimum of ${AREA_MIN} contributors, five coordinated pseudonyms move a share by 10 to 20 points. Rounding to 5 points hides one attacker and not five.
- The backend limits how fast one network can create pseudonyms. It cannot stop a patient person with several networks. This is why the map must describe itself as unverified reports.

## 4. Levels: can phones be compared?

First, what the phones do. The same disturbance, standing the same number of decibels above the room, read as "dB above this phone's quiet baseline" across the simulated phones and rooms (microphone self-noise around ${PARAMETERS.floor[0]} dB(A), rooms around ${PARAMETERS.ambient[0]} dB(A), ${PARAMETERS.compressing * 100} percent of phones compressing):

${table(
  ['True dB above the room', '5th percentile', 'Median', '95th percentile'],
  results.levels.phones.map((r) => [r.trueAbove, r.p5, r.p50, r.p95]),
)}

Then, whether areas can be told apart. The truth is how far disturbances stand above the room in each area. Each contributor has 12 measured records. Rank agreement across the 22 areas:

${table(
  [
    'Contributors per area',
    'Mean of all readings',
    'Median of each phone’s median',
    'Rank within phone (share in own loudest third)',
  ],
  results.levels.table.map((r) => [
    r.contributors,
    r.pooledMean,
    r.deviceMedian,
    r.rankWithinDevice,
  ]),
)}

- **Rank within a phone cannot compare areas at all.** By construction a third of every phone's records are in its loudest third, wherever it is. The agreement is zero and stays zero. This is the limit of the normalisation proposed in the design note: it removes the unknown gain and the unknown noise floor by removing everything that differs between phones, and the area is one of those things.
- Raw differences do carry signal about areas in this model, but only because the model gives every area the same mix of phones and rooms. In a real city, newer phones and quieter rooms are not spread evenly across neighbourhoods, and a difference between two areas could be a difference in phones. The simulation cannot bound that, so it is not evidence that a level map would work.

What rank within a phone can do is compare things **inside** one contributor's records: whether the same people's night records are louder than their day records. Taking the areas where night disturbances truly stand at least 3 dB above or below the rest: the share of them where the estimate gets the direction right, and the rank agreement between the estimated and the true night-minus-day difference:

${table(
  [
    'Contributors',
    'Measured records per phone',
    'Rank: direction right',
    'Rank: agreement',
    'Decibels: direction right',
    'Decibels: agreement',
  ],
  results.withinArea.map((r) => [
    r.contributors,
    r.readingsPerPhone,
    `${r.rankSign}%`,
    r.rankAgreement,
    `${r.decibelSign}%`,
    r.decibelAgreement,
  ]),
)}

- In this model it works at small sizes: ten contributors with six measured records each get the direction right nearly every time. Averaging each phone's own decibel differences does slightly better than ranks and has units. Neither answers "how loud is it here".
- The model is kind to it. Its phones are guesses (no real phone has been tested with this app; see [testing.md](testing.md)), every contributor has records in both halves of the day, and the true differences it is asked to find are 3 dB or more.

The conclusion drawn in the proposal: **the first pilot collects no level at all**, and the within-phone night-versus-day comparison is the one level statistic worth adding later. It should wait until the real-phone checks in testing.md have been done, because until then nobody knows whether the numbers going in mean anything, and it should arrive as a new record version with its own consent. A between-area loudness figure is not supportable by any of the three methods.

## 5. How much survives the thresholds

An area and month is published at ${AREA_MIN} contributors, and a figure within it only if ${K} contributors have a record in it. With one withheld figure a second is withheld so that subtraction does not reveal the first. How much of a breakdown is left:

${table(
  [
    'Contributors',
    'Parts of the day shown, of 4',
    'Kinds shown, of ' + String(CATEGORIES.length),
    'Areas with all four parts shown',
  ],
  results.shown.map((r) => [
    r.contributors,
    r.dayPartsShown,
    r.categoriesShown,
    `${r.allDayParts}%`,
  ]),
)}

The thresholds cost detail in exactly the places where a figure would rest on a few households, which is the intent.

## 6. What the stored rows would give away

Nothing in this section concerns the published figures, which are area totals. It concerns the table behind them, which the operator and the hosting company can read and a break-in would expose. A row has no name, address or date, but one contributor's rows for a month share a scrambled code, so they can be read together. Two questions: is a contributor's month of rows unlike everybody else's, and could somebody who already knows one or two things a person logged (a neighbour, a landlord, the person they complained about) find that person's rows?

${table(
  [
    'Contributors in the area and month',
    'Whose month of rows is unlike any other',
    'Knowing one record: contributors it fits (median)',
    'Knowing one record: fits only them',
    'Knowing two different records: contributors they fit (median)',
    'Knowing two: fits only them',
  ],
  results.linkage.map((r) => [
    r.contributors,
    `${r.uniqueMonth}%`,
    r.oneFactMedian,
    `${r.oneFactAlone}%`,
    r.twoFactsMedian,
    `${r.twoFactsAlone}%`,
  ]),
)}

- Most contributors' months are one of a kind. Coarse fields do not prevent that once a person has more than a few records. The rows are not anonymous to someone who holds the table and already knows what a particular person logged, and the proposal does not call them anonymous.
- What such a person gains is small: the rest of that contributor's rows for the same month, each of which is a part of the day, a kind of noise and a rough length. Nothing links one month to the next, and nothing in a row says who or where within the area.
- This is why the rows are deleted after ${RETENTION_DAYS} days, why the table is never published or shared, and why the open data is the totals only.

## What wording the results support

| Supportable | Not supportable |
| --- | --- |
| "Between 20 and 49 people shared reports for this area in March." | "This area has more noise complaints than that one." |
| "Of the reports shared, about 40% were between 10 pm and 7 am." | "40% of the noise here happens at night." |
| "A typical contributor shared about 2 reports a week." | "There are 2 disturbances a week here." |
| "Music or bass was the most common kind among reports shared." | "Music is the main noise problem here." |
| "Not enough contributors to show." | "It is quiet here." |
| Nothing about decibels. | "It is 62 dB here", "this area is louder". |
`;

writeFileSync(new URL('./results.json', import.meta.url), JSON.stringify(results, null, 2) + '\n');
writeFileSync(new URL('../docs/crowd-map-simulation.md', import.meta.url), doc);
console.log('sim/results.json and docs/crowd-map-simulation.md written');
