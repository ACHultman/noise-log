import { describe, expect, it } from 'vitest';

import { describeSchedule } from '../../src/core/report.ts';
import { easter, vancouverHolidays } from '../../src/core/rules/holidays.ts';
import {
  JURISDICTIONS,
  RECORDING_NOTES,
  TRIBUNAL_NOTES,
  getJurisdiction,
} from '../../src/core/rules/index.ts';
import { TOPICS, type Rule } from '../../src/core/rules/types.ts';
import { vancouver } from '../../src/core/rules/vancouver.ts';

const everyRule: Rule[] = [
  ...JURISDICTIONS.flatMap((j) => j.rules),
  ...RECORDING_NOTES.rules,
  ...TRIBUNAL_NOTES,
];

/** Sites that publish law or decisions themselves. A rule may cite nothing else. */
const PRIMARY_HOSTS = [
  'bylaws.vancouver.ca',
  'vancouver.ca',
  'van311.ca',
  'www.bclaws.gov.bc.ca',
  'www2.gov.bc.ca',
  'laws-lois.justice.gc.ca',
  'decisions.civilresolutionbc.ca',
  'www.bccourts.ca',
  'decisions.scc-csc.ca',
];

describe('every rule', () => {
  it('has a unique id', () => {
    const ids = everyRule.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  for (const rule of everyRule) {
    it(`${rule.id} is cited to a primary source, with a section, a link and a date`, () => {
      expect(TOPICS).toContain(rule.topic);
      expect(rule.heading.length).toBeGreaterThan(5);
      expect(rule.summary.length).toBeGreaterThan(20);
      // A quote, not a paraphrase: long enough to find in the source.
      expect(rule.quote.length).toBeGreaterThan(40);
      expect(rule.quote).not.toMatch(/\s{2,}|\n/);
      expect(rule.source.title.length).toBeGreaterThan(5);
      expect(rule.source.section).toMatch(/s\.|section|Rule|para\./);
      const url = new URL(rule.source.url);
      expect(url.protocol).toBe('https:');
      expect(PRIMARY_HOSTS).toContain(url.hostname);
      expect(rule.source.readOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(Number.isNaN(Date.parse(rule.source.readOn))).toBe(false);
    });
  }

  it('says where the text was read when it was not read at the cited address', () => {
    for (const rule of everyRule) {
      const host = new URL(rule.source.url).hostname;
      if (
        host.endsWith('vancouver.ca') ||
        host === 'van311.ca' ||
        host === 'laws-lois.justice.gc.ca'
      ) {
        expect(rule.source.readVia, rule.id).toBeTruthy();
      }
    }
  });

  it('is written without accusation or advice words', () => {
    for (const rule of everyRule) {
      expect(rule.summary, rule.id).not.toMatch(
        /\b(you should sue|illegal neighbour|guaranteed|will win)\b/i,
      );
    }
  });
});

describe('Vancouver', () => {
  it('is the default, and an unknown id falls back to it', () => {
    expect(getJurisdiction('ca-bc-vancouver')).toBe(vancouver);
    expect(getJurisdiction('nowhere')).toBe(vancouver);
  });

  it('points its schedules at rules that exist and that state the same hours', () => {
    const rule = (id: string): Rule => {
      const found = vancouver.rules.find((r) => r.id === id);
      if (found === undefined) throw new Error(`no rule ${id}`);
      return found;
    };
    // The numbers the app counts with must be the numbers in the quoted text.
    const daytime = rule(vancouver.quietHours.ruleId).quote;
    expect(daytime).toContain('from 7:00 a.m. to 10:00 p.m. on any weekday or Saturday');
    expect(daytime).toContain('from 10:00 a.m. to 10:00 p.m. on any Sunday or holiday');
    expect(vancouver.quietHours.windows.weekday).toEqual([
      { start: 0, end: 420 },
      { start: 1320, end: 1440 },
    ]);
    expect(vancouver.quietHours.windows.saturday).toEqual(vancouver.quietHours.windows.weekday);
    expect(vancouver.quietHours.windows['sunday-holiday']).toEqual([
      { start: 0, end: 600 },
      { start: 1320, end: 1440 },
    ]);

    const construction = rule(vancouver.constructionHours.ruleId).quote;
    expect(construction).toContain(
      'from 7:30 a.m. to 8:00 p.m. on any weekday that is not a holiday',
    );
    expect(construction).toContain(
      'from 10:00 a.m. to 8:00 p.m. on any Saturday that is not a holiday',
    );
    expect(vancouver.constructionHours.windows).toEqual({
      weekday: [{ start: 450, end: 1200 }],
      saturday: [{ start: 600, end: 1200 }],
      'sunday-holiday': [],
    });
    expect(rule(vancouver.holidays.ruleId).topic).toBe('quiet-hours');
  });

  it('describes its hours in words that match', () => {
    expect(describeSchedule(vancouver.quietHours)).toBe(
      'Monday to Friday: before 7 am and from 10 pm. Saturday: before 7 am and from 10 pm. Sunday and holidays: before 10 am and from 10 pm',
    );
    expect(describeSchedule(vancouver.constructionHours)).toBe(
      'Monday to Friday: 7:30 am to 8 pm. Saturday: 10 am to 8 pm. Sunday and holidays: none',
    );
  });

  it('keeps windows inside a day, in order and not overlapping', () => {
    for (const schedule of [vancouver.quietHours, vancouver.constructionHours]) {
      for (const windows of Object.values(schedule.windows)) {
        let last = 0;
        for (const w of windows) {
          expect(w.start).toBeGreaterThanOrEqual(last);
          expect(w.end).toBeGreaterThan(w.start);
          expect(w.end).toBeLessThanOrEqual(1440);
          last = w.end;
        }
      }
    }
  });

  it('covers the topics the app promises', () => {
    const topics = new Set(vancouver.rules.map((r) => r.topic));
    for (const t of [
      'quiet-hours',
      'construction',
      'general',
      'levels',
      'measurement',
      'complaint',
      'strata',
      'tenancy',
    ]) {
      expect(topics, t).toContain(t);
    }
  });
});

describe('holidays', () => {
  it('finds Easter', () => {
    expect(easter(2024)).toEqual([3, 31]);
    expect(easter(2025)).toEqual([4, 20]);
    expect(easter(2026)).toEqual([4, 5]);
    expect(easter(2027)).toEqual([3, 28]);
    expect(easter(2038)).toEqual([4, 25]);
  });

  it('lists the by-law holidays of 2026 on the right dates', () => {
    expect(Object.fromEntries(vancouverHolidays(2026).map((h) => [h.name, h.date]))).toEqual({
      "New Year's Day": '2026-01-01',
      'Family Day': '2026-02-16',
      'Good Friday': '2026-04-03',
      'Easter Monday': '2026-04-06',
      'Victoria Day': '2026-05-18',
      'Canada Day': '2026-07-01',
      'British Columbia Day': '2026-08-03',
      'Labour Day': '2026-09-07',
      'National Day for Truth and Reconciliation': '2026-09-30',
      'Thanksgiving Day': '2026-10-12',
      'Remembrance Day': '2026-11-11',
      'Christmas Day': '2026-12-25',
      'December 26': '2026-12-26',
    });
  });

  it('gets the movable ones right in other years', () => {
    const by = (year: number, name: string): string | undefined =>
      vancouverHolidays(year).find((h) => h.name === name)?.date;
    expect(by(2025, 'Victoria Day')).toBe('2025-05-19');
    expect(by(2027, 'Victoria Day')).toBe('2027-05-24');
    expect(by(2025, 'Family Day')).toBe('2025-02-17');
    expect(by(2025, 'Labour Day')).toBe('2025-09-01');
    expect(by(2025, 'Thanksgiving Day')).toBe('2025-10-13');
    expect(by(2027, 'British Columbia Day')).toBe('2027-08-02');
  });
});

describe('what could not be verified', () => {
  it('is listed, not hidden', () => {
    expect(vancouver.notVerified.length).toBeGreaterThanOrEqual(5);
    expect(vancouver.notVerified.join(' ')).toMatch(/Details step/);
    expect(vancouver.notVerified.join(' ')).toMatch(/not compared by machine/);
  });
});

describe('the recording notes', () => {
  it('say what is uncertain and what the app will not do', () => {
    expect(RECORDING_NOTES.uncertain.length).toBeGreaterThanOrEqual(4);
    expect(RECORDING_NOTES.wont.join(' ')).toMatch(/background/);
    expect(RECORDING_NOTES.wont.join(' ')).toMatch(/Transcribe/);
  });
});
