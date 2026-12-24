import type { Baseline, Calibration, CaptureInfo, Incident } from './model.ts';
import { localParts } from './time.ts';

/**
 * What a phone can honestly say about a level: how far it is above something
 * else measured by the same phone, the same way. This file turns a measured
 * incident into that comparison and a list of reasons to doubt it.
 */

export type Processing = 'off' | 'on' | 'unknown';

const state = (flag: boolean | null): Processing =>
  flag === null ? 'unknown' : flag ? 'on' : 'off';

export interface ProcessingReport {
  autoGainControl: Processing;
  noiseSuppression: Processing;
  echoCancellation: Processing;
  /** off: all three reported off. on: at least one reported on. unknown: otherwise. */
  overall: Processing;
}

export function processing(capture: CaptureInfo): ProcessingReport {
  const autoGainControl = state(capture.autoGainControl);
  const noiseSuppression = state(capture.noiseSuppression);
  const echoCancellation = state(capture.echoCancellation);
  const all = [autoGainControl, noiseSuppression, echoCancellation];
  const overall: Processing =
    all.includes('on') || capture.voiceIsolation === true
      ? 'on'
      : all.every((s) => s === 'off')
        ? 'off'
        : 'unknown';
  return { autoGainControl, noiseSuppression, echoCancellation, overall };
}

/** Reasons two captures should not be compared. Empty means none found. */
export function incomparable(a: CaptureInfo, b: CaptureInfo): string[] {
  const reasons: string[] = [];
  // Version numbers are ignored: a browser update every month should not
  // throw away a baseline. A change of browser or platform should.
  const family = (browser: string): string => browser.replace(/\s\d+/g, '');
  if (family(a.browser) !== family(b.browser)) reasons.push('a different browser or device');
  if (a.deviceLabel !== '' && b.deviceLabel !== '' && a.deviceLabel !== b.deviceLabel) {
    reasons.push('a different microphone');
  }
  if (
    a.autoGainControl !== b.autoGainControl ||
    a.noiseSuppression !== b.noiseSuppression ||
    a.echoCancellation !== b.echoCancellation
  ) {
    reasons.push('different signal processing');
  }
  return reasons;
}

const samePlace = (a: string, b: string): boolean =>
  a.trim().toLowerCase() === b.trim().toLowerCase() && a.trim() !== '';

/** Hours between two times of day, the short way round the clock. */
export function hoursApart(minuteA: number, minuteB: number): number {
  const d = Math.abs(minuteA - minuteB) % 1440;
  return Math.min(d, 1440 - d) / 60;
}

export interface BaselineChoice {
  baseline: Baseline;
  samePlace: boolean;
  hoursApart: number;
  incomparable: string[];
}

/**
 * The baseline to compare an incident with: comparable capture first, then
 * the same place, then the nearest time of day. Returns null if there is no
 * baseline at all.
 */
export function chooseBaseline(
  incident: Incident,
  baselines: readonly Baseline[],
): BaselineChoice | null {
  if (incident.capture === null) return null;
  const capture = incident.capture;
  const minute = localParts(Date.parse(incident.startUtc), incident.utcOffsetMinutes).minuteOfDay;
  const scored = baselines.map((baseline) => {
    const choice: BaselineChoice = {
      baseline,
      samePlace: samePlace(baseline.place, incident.place),
      hoursApart: hoursApart(
        minute,
        localParts(Date.parse(baseline.startUtc), baseline.utcOffsetMinutes).minuteOfDay,
      ),
      incomparable: incomparable(capture, baseline.capture),
    };
    const score =
      choice.incomparable.length * 1000 + (choice.samePlace ? 0 : 100) + choice.hoursApart;
    return { choice, score };
  });
  scored.sort(
    (x, y) =>
      x.score - y.score || x.choice.baseline.startUtc.localeCompare(y.choice.baseline.startUtc),
  );
  return scored[0]?.choice ?? null;
}

/** C minus A at or above this is called out as low-frequency content. */
export const LOW_FREQUENCY_DB = 10;
/** A difference under this is not called a difference. */
export const NOT_CLEARLY_ABOVE_DB = 3;
/** Uncertainty assigned to the phone itself when a calibration is used, dB. See docs/measurement.md. */
export const PHONE_UNCERTAINTY_DB = 3;
/** Extra uncertainty when the level is far from the level calibrated at, dB. */
export const FAR_FROM_CALIBRATION_DB = 2;
export const FAR_DB = 20;

export interface AbsoluteEstimate {
  dbA: number;
  /** Plus or minus, whole dB, rounded up. */
  uncertaintyDb: number;
}

/**
 * dB(A) from a one-point calibration, or null where the calibration cannot be
 * applied: no calibration, automatic gain not confirmed off, or a different
 * capture chain from the one calibrated.
 */
export function absolute(
  leqA: number,
  capture: CaptureInfo,
  calibration: Calibration | null,
): AbsoluteEstimate | null {
  if (calibration === null) return null;
  if (processing(capture).overall === 'on') return null;
  // Safari reports only echo cancellation. Turning that off is what removes
  // its voice-processing unit, gain control included, so either flag will do.
  if (capture.autoGainControl !== false && capture.echoCancellation !== false) return null;
  if (incomparable(capture, calibration.capture).length > 0) return null;
  const dbA = leqA + (calibration.referenceDbA - calibration.measuredLeqA);
  const far = Math.abs(dbA - calibration.referenceDbA) > FAR_DB ? FAR_FROM_CALIBRATION_DB : 0;
  const u = Math.sqrt(calibration.referenceToleranceDb ** 2 + PHONE_UNCERTAINTY_DB ** 2) + far;
  return { dbA: Math.round(dbA), uncertaintyDb: Math.ceil(u - 1e-9) };
}

export interface LevelDescription {
  /** What the comparison is against. */
  basis: 'baseline' | 'own-background' | 'none';
  /** One sentence for a list or a table cell. */
  headline: string;
  /** LAeq minus the reference, whole dB. */
  aboveDb: number | null;
  /** LAFmax minus the reference, whole dB. */
  maxAboveDb: number | null;
  /** LCeq minus LAeq, whole dB. */
  cMinusA: number;
  lowFrequency: boolean;
  /** Reasons the figures deserve less trust, in plain words. */
  caveats: string[];
  absolute: AbsoluteEstimate | null;
  baseline: BaselineChoice | null;
}

const whole = (x: number): number => Math.round(x);

function above(delta: number, what: string): string {
  if (delta < NOT_CLEARLY_ABOVE_DB)
    return `Not clearly above ${what} (within ${NOT_CLEARLY_ABOVE_DB} dB)`;
  return `About ${whole(delta)} dB above ${what}`;
}

export function describeLevel(
  incident: Incident,
  baselines: readonly Baseline[],
  calibration: Calibration | null,
): LevelDescription | null {
  const { level, capture } = incident;
  if (level === null || capture === null) return null;

  const caveats: string[] = [];
  const proc = processing(capture);
  if (proc.overall === 'on') {
    const which = [
      proc.autoGainControl === 'on' ? 'automatic gain control' : null,
      proc.noiseSuppression === 'on' ? 'noise suppression' : null,
      proc.echoCancellation === 'on' ? 'echo cancellation' : null,
      capture.voiceIsolation === true ? 'voice isolation' : null,
    ].filter((x): x is string => x !== null);
    caveats.push(
      `The browser reported ${which.join(' and ')} switched on. These change the level as they go, so differences here are compressed and should not be relied on.`,
    );
  } else if (proc.overall === 'unknown') {
    caveats.push(
      proc.echoCancellation === 'off'
        ? 'The browser reported echo cancellation off and did not report on automatic gain control or noise suppression. Safari reports only the first. If gain control was active, differences here are smaller than they really were.'
        : 'The browser did not report whether it was processing the microphone signal. If automatic gain control was on, differences here are smaller than they really were.',
    );
  }
  if (level.clippedSamples > 0) {
    caveats.push(
      'The microphone input reached its maximum during this recording. The real level was higher than the figures say.',
    );
  }
  if (
    incident.wallSeconds !== null &&
    incident.wallSeconds > 5 &&
    level.seconds < 0.95 * incident.wallSeconds
  ) {
    caveats.push(
      `The microphone delivered ${Math.round(level.seconds)} s of sound in ${Math.round(incident.wallSeconds)} s. The browser paused the capture for part of the time, probably because the screen locked or the app went to the background.`,
    );
  }
  if (level.seconds < 5)
    caveats.push('Under five seconds were measured. That is too short to say much.');
  if (level.leqA <= -85) {
    caveats.push('The signal was close to silence. The microphone may have been muted or covered.');
  }

  const cMinusA = whole(level.leqC - level.leqA);
  const lowFrequency = cMinusA >= LOW_FREQUENCY_DB;

  const choice = chooseBaseline(incident, baselines);
  let basis: LevelDescription['basis'] = 'none';
  let headline = 'Measured, with nothing to compare it to';
  let aboveDb: number | null = null;
  let maxAboveDb: number | null = null;

  if (choice?.incomparable.length === 0) {
    basis = 'baseline';
    aboveDb = whole(level.leqA - choice.baseline.level.leqA);
    maxAboveDb = whole(level.lafMax - choice.baseline.level.leqA);
    headline = above(level.leqA - choice.baseline.level.leqA, "the room's quiet baseline");
    if (!choice.samePlace)
      caveats.push('The quiet baseline was taken in a different part of the home.');
    if (choice.hoursApart > 3) {
      caveats.push(
        `The quiet baseline was taken at a different time of day (${Math.round(choice.hoursApart)} hours apart). A room is usually quieter at night.`,
      );
    }
  } else if (level.l90 !== null) {
    basis = 'own-background';
    aboveDb = whole(level.leqA - level.l90);
    maxAboveDb = whole(level.lafMax - level.l90);
    headline = above(level.leqA - level.l90, 'the quietest tenth of the same recording');
    if (choice !== null) {
      caveats.push(
        `A quiet baseline exists but was taken with ${choice.incomparable.join(' and ')}, so it was not used.`,
      );
    }
    caveats.push(
      'With no quiet baseline, the comparison is with the quietest moments of the recording itself. If the noise never paused, this understates it.',
    );
  }

  return {
    basis,
    headline,
    aboveDb,
    maxAboveDb,
    cMinusA,
    lowFrequency,
    caveats,
    absolute: absolute(level.leqA, capture, calibration),
    baseline: choice,
  };
}
