import { describe, expect, it } from 'vitest';

import { vancouver } from '../../src/core/rules/vancouver.ts';
import {
  byHour,
  classify,
  dayKind,
  daysInPeriod,
  inPeriod,
  parseDate,
  secondsInside,
  totals,
} from '../../src/core/summary.ts';
import { PDT, incident } from './fixtures.ts';

describe('kinds of day', () => {
  it('treats Sundays and by-law holidays alike', () => {
    expect(dayKind('2026-03-02', 1, vancouver)).toBe('weekday');
    expect(dayKind('2026-03-07', 6, vancouver)).toBe('saturday');
    expect(dayKind('2026-03-08', 0, vancouver)).toBe('sunday-holiday');
    // Canada Day 2026 is a Wednesday; Easter Monday is a Monday.
    expect(dayKind('2026-07-01', 3, vancouver)).toBe('sunday-holiday');
    expect(dayKind('2026-04-06', 1, vancouver)).toBe('sunday-holiday');
    // A holiday that falls on a Saturday is a holiday.
    expect(dayKind('2026-12-26', 6, vancouver)).toBe('sunday-holiday');
  });
});

describe('night hours', () => {
  it('06:02 on a Monday is night; 07:00 is not', () => {
    expect(classify(incident('2026-03-02', '06:02', 7), vancouver).startedInQuietHours).toBe(true);
    expect(classify(incident('2026-03-02', '07:00', 7), vancouver).startedInQuietHours).toBe(false);
    expect(classify(incident('2026-03-02', '21:59', 1), vancouver).startedInQuietHours).toBe(false);
    expect(classify(incident('2026-03-02', '22:00', 1), vancouver).startedInQuietHours).toBe(true);
  });

  it('09:30 is night on a Sunday and on a holiday, not on a Saturday', () => {
    expect(classify(incident('2026-03-08', '09:30', 10), vancouver).startedInQuietHours).toBe(true);
    expect(
      classify(incident('2026-07-01', '09:30', 10, { utcOffsetMinutes: PDT }), vancouver)
        .startedInQuietHours,
    ).toBe(true);
    expect(classify(incident('2026-03-07', '09:30', 10), vancouver).startedInQuietHours).toBe(
      false,
    );
  });

  it('counts only the part of an entry that is inside the hours', () => {
    // 06:40 to 07:20 on a weekday: 20 minutes of night.
    expect(classify(incident('2026-03-02', '06:40', 40), vancouver).quietSeconds).toBe(20 * 60);
    // 21:30 to 22:30: 30 minutes.
    expect(classify(incident('2026-03-02', '21:30', 60), vancouver).quietSeconds).toBe(30 * 60);
  });

  it('follows an entry across midnight into a different kind of day', () => {
    // Saturday 23:00 to Sunday 09:30. Saturday night 1 h, then Sunday is night until 10:00: 9.5 h.
    const c = classify(incident('2026-03-07', '23:00', 630), vancouver);
    expect(c.quietSeconds).toBe(630 * 60);
    // Friday 23:00 to Saturday 09:30: 1 h, then night until 07:00 only.
    expect(classify(incident('2026-03-06', '23:00', 630), vancouver).quietSeconds).toBe(8 * 3600);
  });

  it('uses the offset stored with the entry, not the machine\u2019s zone', () => {
    // The same instant, logged by a phone on Pacific Daylight Time.
    const summer = incident('2026-07-06', '06:30', 10, { utcOffsetMinutes: PDT });
    expect(summer.startUtc).toBe('2026-07-06T13:30:00.000Z');
    expect(classify(summer, vancouver).startedInQuietHours).toBe(true);
  });

  it('adds up window by window', () => {
    const start = Date.parse('2026-03-02T08:00:00Z'); // 00:00 local, Monday
    expect(secondsInside(start, start + 86_400_000, -480, vancouver.quietHours, vancouver)).toBe(
      9 * 3600,
    );
    expect(
      secondsInside(start, start + 86_400_000, -480, vancouver.constructionHours, vancouver),
    ).toBe(12.5 * 3600);
  });
});

describe('construction hours', () => {
  it('06:02 on a weekday is wholly outside; noon is wholly inside', () => {
    expect(classify(incident('2026-03-02', '06:02', 7), vancouver).outsideConstructionSeconds).toBe(
      7 * 60,
    );
    expect(
      classify(incident('2026-03-02', '12:00', 60), vancouver).outsideConstructionSeconds,
    ).toBe(0);
  });

  it('07:00 to 08:00 on a weekday has 30 minutes outside', () => {
    expect(
      classify(incident('2026-03-02', '07:00', 60), vancouver).outsideConstructionSeconds,
    ).toBe(30 * 60);
  });

  it('Saturday starts at 10; Sunday and holidays have no permitted hours', () => {
    expect(
      classify(incident('2026-03-07', '09:00', 120), vancouver).outsideConstructionSeconds,
    ).toBe(3600);
    expect(
      classify(incident('2026-03-08', '13:00', 30), vancouver).outsideConstructionSeconds,
    ).toBe(30 * 60);
    expect(
      classify(incident('2026-05-18', '13:00', 30, { utcOffsetMinutes: PDT }), vancouver)
        .outsideConstructionSeconds,
    ).toBe(30 * 60);
  });

  it('is not worked out for other kinds of sound', () => {
    expect(
      classify(incident('2026-03-02', '06:02', 7, { category: 'music' }), vancouver)
        .outsideConstructionSeconds,
    ).toBeNull();
  });
});

describe('periods and totals', () => {
  const log = [
    incident('2026-03-02', '06:02', 7),
    incident('2026-03-02', '12:30', 45),
    incident('2026-03-03', '23:10', 80, { category: 'music' }),
    incident('2026-03-08', '09:15', 20),
    incident('2026-03-20', '14:00', 10, {
      category: 'animals',
      kind: 'manual',
      level: null,
      capture: null,
    }),
  ];

  it('validates dates', () => {
    expect(parseDate('2026-02-29')).toBeNull();
    expect(parseDate('2024-02-29')).toEqual({ year: 2024, month: 2, day: 29 });
    expect(parseDate('2 March')).toBeNull();
    expect(daysInPeriod({ from: '2026-03-01', to: '2026-03-31' })).toBe(31);
  });

  it('selects by the local date an entry started on, oldest first', () => {
    const march = inPeriod([...log].reverse(), { from: '2026-03-02', to: '2026-03-08' });
    expect(march).toHaveLength(4);
    expect(march[0]?.startUtc.localeCompare(march[3]?.startUtc ?? '')).toBeLessThan(0);
    // 23:10 local on the 3rd is already the 4th in UTC. It belongs to the 3rd.
    expect(inPeriod(log, { from: '2026-03-03', to: '2026-03-03' })).toHaveLength(1);
  });

  it('adds up a period', () => {
    const period = { from: '2026-03-01', to: '2026-03-31' };
    const t = totals(inPeriod(log, period), period, vancouver);
    expect(t.incidents).toBe(5);
    expect(t.measured).toBe(4);
    expect(t.manual).toBe(1);
    expect(t.totalSeconds).toBe((7 + 45 + 80 + 20 + 10) * 60);
    expect(t.longestSeconds).toBe(80 * 60);
    expect(t.medianSeconds).toBe(20 * 60);
    expect(t.daysWithIncidents).toBe(4);
    expect(t.daysInPeriod).toBe(31);
    // 06:02 Monday, 23:10 Tuesday and 09:15 Sunday began at night.
    expect(t.startedInQuietHours).toBe(3);
    expect(t.quietSeconds).toBe((7 + 80 + 20) * 60);
    expect(t.constructionIncidents).toBe(3);
    // 06:02 Monday and Sunday morning are outside; 12:30 Monday is inside.
    expect(t.constructionOutsideHours).toBe(2);
    expect(t.constructionOutsideSeconds).toBe((7 + 20) * 60);
    expect(t.byCategory[0]).toEqual({ category: 'construction', incidents: 3, seconds: 72 * 60 });
  });

  it('spreads an entry over the hours it covered', () => {
    const hours = byHour([incident('2026-03-02', '06:40', 50), incident('2026-03-03', '06:10', 5)]);
    expect(hours[6]).toEqual({ hour: 6, started: 2, seconds: 25 * 60 });
    expect(hours[7]).toEqual({ hour: 7, started: 0, seconds: 30 * 60 });
    expect(hours.reduce((t, h) => t + h.seconds, 0)).toBe(55 * 60);
  });

  it('handles an empty log', () => {
    const period = { from: '2026-03-01', to: '2026-03-07' };
    const t = totals([], period, vancouver);
    expect(t.incidents).toBe(0);
    expect(t.medianSeconds).toBe(0);
    expect(byHour([]).every((h) => h.seconds === 0)).toBe(true);
  });
});
