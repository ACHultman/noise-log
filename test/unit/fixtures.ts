import type { LevelSummary } from '../../src/core/dsp/meter.ts';
import type { Baseline, CaptureInfo, Incident } from '../../src/core/model.ts';

export const PST = -480;
export const PDT = -420;

export const capture = (patch: Partial<CaptureInfo> = {}): CaptureInfo => ({
  sampleRate: 48000,
  autoGainControl: false,
  noiseSuppression: false,
  echoCancellation: false,
  voiceIsolation: null,
  channelCount: 1,
  deviceLabel: '',
  browser: 'Chrome 140 on Android',
  ...patch,
});

export const level = (patch: Partial<LevelSummary> = {}): LevelSummary => ({
  sampleRate: 48000,
  seconds: 420,
  leqA: -40,
  leqC: -34,
  leqZ: -33,
  lafMax: -27,
  l10: -36,
  l50: -42,
  l90: -55,
  peak: -12,
  clippedSamples: 0,
  bands: [
    { hz: 31.5, leq: -60 },
    { hz: 63, leq: -45 },
    { hz: 125, leq: -40 },
    { hz: 250, leq: -42 },
    { hz: 500, leq: -45 },
    { hz: 1000, leq: -48 },
    { hz: 2000, leq: -52 },
    { hz: 4000, leq: -58 },
    { hz: 8000, leq: -64 },
  ],
  trace: { a: [-41, -40, -39.5, -40.2], c: [-35, -34, -33.5, -34.1] },
  ...patch,
});

let n = 0;

/** An incident starting at a local wall-clock time, e.g. local('2026-03-02', '06:02', 7). */
export function incident(
  date: string,
  time: string,
  minutes: number,
  patch: Partial<Incident> = {},
): Incident {
  const offset = patch.utcOffsetMinutes ?? PST;
  const start = Date.parse(`${date}T${time}:00Z`) - offset * 60_000;
  const measured = (patch.kind ?? 'measured') === 'measured';
  return {
    id: `inc-${String(++n).padStart(4, '0')}`,
    kind: 'measured',
    startUtc: new Date(start).toISOString(),
    endUtc: new Date(start + minutes * 60_000).toISOString(),
    timeZone: 'America/Vancouver',
    utcOffsetMinutes: offset,
    durationSeconds: minutes * 60,
    timesEstimated: false,
    clockCheck: null,
    category: 'construction',
    place: 'Bedroom',
    windows: 'closed',
    sourceDescription: '',
    effects: [],
    loudness: null,
    note: '',
    level: measured ? level({ seconds: minutes * 60 }) : null,
    capture: measured ? capture() : null,
    wallSeconds: measured ? minutes * 60 : null,
    clip: null,
    createdUtc: new Date(start + minutes * 60_000).toISOString(),
    editedUtc: null,
    ...patch,
  };
}

export function baseline(date: string, time: string, patch: Partial<Baseline> = {}): Baseline {
  const offset = patch.utcOffsetMinutes ?? PST;
  return {
    id: `base-${++n}`,
    startUtc: new Date(Date.parse(`${date}T${time}:00Z`) - offset * 60_000).toISOString(),
    timeZone: 'America/Vancouver',
    utcOffsetMinutes: offset,
    place: 'Bedroom',
    windows: 'closed',
    level: level({
      leqA: -58,
      leqC: -50,
      leqZ: -49,
      lafMax: -52,
      l10: -56,
      l50: -58,
      l90: -60,
      seconds: 30,
    }),
    capture: capture(),
    ...patch,
  };
}
