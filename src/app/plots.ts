import type { LevelSummary } from '../core/dsp/meter.ts';
import { svg } from './dom.ts';

/**
 * The level over time, one point per second, as dB above `reference`.
 * The solid line is A-weighted. The dashed line is C-weighted, which shows
 * the bass that A-weighting hides.
 */
export function tracePlot(
  level: LevelSummary,
  reference: number,
  referenceLabel: string,
): SVGElement | null {
  const a = level.trace.a;
  const c = level.trace.c;
  if (a.length < 2) return null;
  const W = 640;
  const H = 220;
  const left = 38;
  const bottom = 26;
  const top = 10;
  const all = [...a, ...c].map((v) => v - reference);
  const lo = Math.floor(Math.min(0, ...all) / 10) * 10;
  const hi = Math.max(lo + 20, Math.ceil(Math.max(...all) / 10) * 10);
  const x = (i: number): number => left + (i / (a.length - 1)) * (W - left - 6);
  const y = (v: number): number => top + (1 - (v - lo) / (hi - lo)) * (H - top - bottom);
  const path = (values: number[]): string =>
    values
      .map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(v - reference).toFixed(1)}`)
      .join('');
  const root = svg('svg', {
    class: 'plot',
    viewBox: `0 0 ${W} ${H}`,
    role: 'img',
    'aria-label': `Level over ${a.length} seconds, in decibels above ${referenceLabel}. Solid line A-weighted, dashed line C-weighted.`,
  });
  for (let v = lo; v <= hi; v += 10) {
    root.append(
      svg('line', { class: 'axis', x1: left, x2: W - 6, y1: y(v), y2: y(v) }),
      svg('text', { x: left - 5, y: y(v) + 4, 'text-anchor': 'end' }, `${v > 0 ? '+' : ''}${v}`),
    );
  }
  root.append(
    svg('path', { class: 'line2', d: path(c) }),
    svg('path', { class: 'line', d: path(a) }),
    svg('text', { x: left, y: H - 6 }, '0 s'),
    svg('text', { x: W - 6, y: H - 6, 'text-anchor': 'end' }, `${a.length} s`),
  );
  return root;
}

/** Octave-band levels as bars, in dB relative to `reference` per band (or a single number). */
export function bandPlot(level: LevelSummary, reference: LevelSummary | null): SVGElement | null {
  if (level.bands.length === 0) return null;
  const refFor = (hz: number): number | null =>
    reference?.bands.find((b) => b.hz === hz)?.leq ?? null;
  const bars = level.bands.map((b) => {
    const r = refFor(b.hz);
    return { hz: b.hz, value: r === null ? null : b.leq - r, raw: b.leq };
  });
  const relative = reference !== null && bars.every((b) => b.value !== null);
  const values = bars.map((b) => (relative ? (b.value as number) : b.raw));
  const W = 640;
  const H = 200;
  const left = 38;
  const bottom = 26;
  const top = 10;
  const lo = relative
    ? Math.min(0, Math.floor(Math.min(...values) / 10) * 10)
    : Math.floor(Math.min(...values) / 10) * 10 - 10;
  const hi = Math.max(lo + 20, Math.ceil(Math.max(...values) / 10) * 10);
  const slot = (W - left - 6) / bars.length;
  const y = (v: number): number => top + (1 - (v - lo) / (hi - lo)) * (H - top - bottom);
  const label = (hz: number): string => (hz >= 1000 ? `${hz / 1000}k` : String(hz));
  const root = svg('svg', {
    class: 'plot',
    viewBox: `0 0 ${W} ${H}`,
    role: 'img',
    'aria-label': relative
      ? `Level in each octave band, in decibels above the quiet baseline: ${bars.map((b, i) => `${label(b.hz)} hertz ${Math.round(values[i] as number)}`).join(', ')}.`
      : `Level in each octave band, in decibels relative to full scale: ${bars.map((b, i) => `${label(b.hz)} hertz ${Math.round(values[i] as number)}`).join(', ')}.`,
  });
  for (let v = lo; v <= hi; v += 10) {
    root.append(
      svg('line', { class: 'axis', x1: left, x2: W - 6, y1: y(v), y2: y(v) }),
      svg(
        'text',
        { x: left - 5, y: y(v) + 4, 'text-anchor': 'end' },
        `${relative && v > 0 ? '+' : ''}${v}`,
      ),
    );
  }
  bars.forEach((b, i) => {
    const v = values[i] as number;
    const base = y(relative ? Math.max(lo, 0) : lo);
    const topY = Math.min(base, y(v));
    root.append(
      svg('rect', {
        class: 'bar',
        x: left + i * slot + 5,
        y: topY,
        width: slot - 10,
        height: Math.max(1, Math.abs(base - y(v))),
      }),
      svg(
        'text',
        { x: left + i * slot + slot / 2, y: H - 6, 'text-anchor': 'middle' },
        label(b.hz),
      ),
    );
  });
  return root;
}
