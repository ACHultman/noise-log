import { describe, expect, it } from 'vitest';

import {
  CSV_COLUMNS,
  clipFileName,
  incidentsCsv,
  newArchive,
  packArchive,
  sha256Hex,
  unpackArchive,
} from '../../src/core/archive.ts';
import { parseCsv } from '../../src/core/csv.ts';
import {
  ArchiveError,
  type Calibration,
  type Incident,
  parseArchive,
} from '../../src/core/model.ts';
import {
  buildReport,
  factLines,
  levelCell,
  methodParagraphs,
  reportHtml,
  standaloneReport,
} from '../../src/core/report.ts';
import { vancouver } from '../../src/core/rules/vancouver.ts';
import { unzip } from '../../src/core/zip.ts';
import { baseline, capture, incident, level } from './fixtures.ts';

const profile = {
  name: 'A. Tenant',
  address: '302 - 1234 Example St',
  jurisdiction: 'ca-bc-vancouver',
};

async function withClip(i: Incident, bytes: Uint8Array): Promise<Incident> {
  return {
    ...i,
    clip: {
      id: `clip-${i.id}`,
      mime: 'audio/mp4',
      bytes: bytes.length,
      seconds: 30,
      sha256: await sha256Hex(bytes),
      offsetSeconds: 12,
    },
  };
}

function sampleLog(): { incidents: Incident[]; baselines: ReturnType<typeof baseline>[] } {
  return {
    baselines: [baseline('2026-03-01', '05:50')],
    incidents: [
      incident('2026-03-02', '06:02', 7, {
        note: 'Jackhammer, then a truck reversing.',
        effects: ['woke'],
        sourceDescription: 'the site across the lane',
      }),
      incident('2026-03-03', '23:10', 80, {
        category: 'music',
        level: level({ leqA: -45, leqC: -29, lafMax: -38, seconds: 4800 }),
        loudness: 4,
      }),
      incident('2026-03-05', '06:15', 30, { capture: capture({ autoGainControl: true }) }),
      incident('2026-03-08', '09:15', 20, {
        kind: 'manual',
        level: null,
        capture: null,
        timesEstimated: true,
        note: '=SUM(A1) <b>drilling</b> & "banging"',
      }),
      incident('2026-04-01', '12:00', 5),
    ],
  };
}

const period = { from: '2026-03-01', to: '2026-03-31' };
const now = new Date('2026-04-02T17:00:00Z');

function report(
  overrides: {
    calibration?: Calibration | null;
    incidents?: Incident[];
    baselines?: ReturnType<typeof baseline>[];
  } = {},
) {
  const log = sampleLog();
  return buildReport({
    incidents: overrides.incidents ?? log.incidents,
    baselines: overrides.baselines ?? log.baselines,
    calibration: overrides.calibration ?? null,
    profile,
    period,
    jurisdiction: vancouver,
    appVersion: '0.1.0',
    now,
    nowOffsetMinutes: -420,
  });
}

describe('the backup archive', () => {
  it('round-trips a log and its clips, byte for byte', async () => {
    const log = sampleLog();
    const audio = new Uint8Array(4000).map((_, i) => (i * 7) % 256);
    log.incidents[0] = await withClip(log.incidents[0] as Incident, audio);
    const archive = newArchive(
      { profile, incidents: log.incidents, baselines: log.baselines, calibration: null },
      '0.1.0',
      now,
    );
    const packed = packArchive(
      archive,
      [{ id: log.incidents[0].clip?.id ?? '', mime: 'audio/mp4', data: audio }],
      vancouver,
      now,
    );

    const names = unzip(packed).map((e) => e.name);
    expect(names).toEqual([
      'README.txt',
      'noise-log.json',
      'incidents.csv',
      'clips/2026-03-02_060200_clip-inc.m4a',
    ]);

    const back = await unpackArchive(packed);
    expect(back.archive).toEqual(archive);
    expect(back.missingClips).toEqual([]);
    expect(back.clips).toHaveLength(1);
    expect(Array.from(back.clips[0]?.data ?? [])).toEqual(Array.from(audio));
  });

  it('reads the bare JSON too, and reports clips that are not there', async () => {
    const log = sampleLog();
    log.incidents[0] = await withClip(log.incidents[0] as Incident, new Uint8Array([1, 2, 3]));
    const archive = newArchive(
      { profile, incidents: log.incidents, baselines: [], calibration: null },
      '0.1.0',
      now,
    );
    const back = await unpackArchive(new TextEncoder().encode(JSON.stringify(archive)));
    expect(back.archive.incidents).toHaveLength(5);
    expect(back.missingClips).toEqual(['clips/2026-03-02_060200_clip-inc.m4a']);
    expect(back.archive.incidents[0]?.clip).toBeNull();
  });

  it('refuses a clip that was changed after it was logged', async () => {
    const log = sampleLog();
    const audio = new Uint8Array([1, 2, 3, 4]);
    log.incidents[0] = await withClip(log.incidents[0] as Incident, audio);
    const archive = newArchive(
      { profile, incidents: log.incidents, baselines: [], calibration: null },
      '0.1.0',
      now,
    );
    const packed = packArchive(
      archive,
      [
        {
          id: log.incidents[0].clip?.id ?? '',
          mime: 'audio/mp4',
          data: new Uint8Array([9, 9, 9, 9]),
        },
      ],
      vancouver,
      now,
    );
    await expect(unpackArchive(packed)).rejects.toThrow(/does not match the checksum/);
  });

  it('refuses to pack when a listed clip is missing', async () => {
    const log = sampleLog();
    log.incidents[0] = await withClip(log.incidents[0] as Incident, new Uint8Array([1]));
    const archive = newArchive(
      { profile, incidents: log.incidents, baselines: [], calibration: null },
      '0.1.0',
      now,
    );
    expect(() => packArchive(archive, [], vancouver, now)).toThrow(ArchiveError);
  });

  it('names clip files by local date and time', async () => {
    const i = await withClip(incident('2026-03-02', '06:02', 7), new Uint8Array([1]));
    expect(clipFileName(i)).toMatch(/^clips\/2026-03-02_060200_clip-inc\.m4a$/);
    expect(
      clipFileName({
        ...i,
        clip: i.clip === null ? null : { ...i.clip, mime: 'audio/webm;codecs=opus' },
      }),
    ).toMatch(/\.webm$/);
    expect(clipFileName(incident('2026-03-02', '06:02', 7))).toBeNull();
  });
});

describe('reading an archive someone hands you', () => {
  const good = (): Record<string, unknown> =>
    JSON.parse(
      JSON.stringify(
        newArchive(
          {
            profile,
            incidents: sampleLog().incidents,
            baselines: sampleLog().baselines,
            calibration: null,
          },
          '0.1.0',
          now,
        ),
      ),
    ) as Record<string, unknown>;

  it('accepts what the app writes', () => {
    expect(parseArchive(good()).incidents).toHaveLength(5);
  });

  it('says what is wrong and where', () => {
    const cases: [(a: Record<string, unknown>) => void, RegExp][] = [
      [
        (a) => {
          a['format'] = 'something-else';
        },
        /not a noise-log export/,
      ],
      [
        (a) => {
          a['schemaVersion'] = 99;
        },
        /schema version 99/,
      ],
      [
        (a) => {
          (a['incidents'] as Record<string, unknown>[])[0]!['startUtc'] = 'yesterday';
        },
        /incidents\[0\]\.startUtc/,
      ],
      [
        (a) => {
          (a['incidents'] as Record<string, unknown>[])[1]!['category'] = 'neighbours';
        },
        /incidents\[1\]\.category: expected one of/,
      ],
      [
        (a) => {
          (a['incidents'] as Record<string, unknown>[])[0]!['endUtc'] = '2020-01-01T00:00:00Z';
        },
        /at or after startUtc/,
      ],
      [
        (a) => {
          (a['incidents'] as Record<string, unknown>[])[0]!['note'] = 'x'.repeat(3000);
        },
        /at most 2000 characters/,
      ],
      [
        (a) => {
          ((a['incidents'] as Record<string, unknown>[])[0]!['level'] as Record<string, unknown>)[
            'leqA'
          ] = 'loud';
        },
        /level\.leqA: expected a number/,
      ],
      [
        (a) => {
          (a['incidents'] as Record<string, unknown>[])[1]!['id'] = (
            a['incidents'] as Record<string, unknown>[]
          )[0]!['id'];
        },
        /appears twice/,
      ],
      [
        (a) => {
          (a['incidents'] as Record<string, unknown>[])[0]!['id'] = '../../etc';
        },
        /an id of letters/,
      ],
      [
        (a) => {
          a['incidents'] = 'none';
        },
        /archive\.incidents: expected a list/,
      ],
    ];
    for (const [damage, message] of cases) {
      const a = good();
      damage(a);
      expect(() => parseArchive(a)).toThrow(message);
    }
    expect(() => parseArchive(null)).toThrow(ArchiveError);
    expect(() => parseArchive([])).toThrow(ArchiveError);
  });

  it('drops fields it does not know instead of storing them', () => {
    const a = good();
    (a['incidents'] as Record<string, unknown>[])[0]!['__proto__polluted'] = true;
    (a['incidents'] as Record<string, unknown>[])[0]!['extra'] = { anything: 1 };
    const parsed = parseArchive(a);
    expect(Object.keys(parsed.incidents[0] ?? {})).not.toContain('extra');
  });
});

describe('CSV export', () => {
  it('has one row per incident under a fixed header, and survives a spreadsheet', () => {
    const log = sampleLog();
    const rows = parseCsv(incidentsCsv(log.incidents, log.baselines, null, vancouver));
    expect(rows[0]).toEqual([...CSV_COLUMNS]);
    expect(rows).toHaveLength(6);
    const col = (name: (typeof CSV_COLUMNS)[number]): number => CSV_COLUMNS.indexOf(name);
    const first = rows[1] as string[];
    expect(first[col('date_local')]).toBe('2026-03-02');
    expect(first[col('start_local')]).toBe('06:02:00');
    expect(first[col('utc_offset')]).toBe('UTC-08:00');
    expect(first[col('started_in_night_hours')]).toBe('yes');
    expect(first[col('compared_with')]).toBe('quiet baseline');
    expect(first[col('average_above_db')]).toBe('18');
    expect(first[col('estimated_dba')]).toBe('');
    expect(first[col('effects')]).toBe('Woke me');
    // The manual entry's note began with "=": it must come back as text, not a formula.
    const manual = rows[4] as string[];
    expect(manual[col('kind')]).toBe('manual');
    expect(manual[col('note')]).toBe('\'=SUM(A1) <b>drilling</b> & "banging"');
    expect(manual[col('leq_a_dbfs')]).toBe('');
  });
});

describe('the report', () => {
  it('covers the period and nothing outside it', () => {
    const r = report();
    expect(r.rows).toHaveLength(4);
    expect(r.rows.map((row) => row.number)).toEqual([1, 2, 3, 4]);
    expect(r.totals.incidents).toBe(4);
    expect(r.totals.daysInPeriod).toBe(31);
  });

  it('describes levels as differences and flags the doubtful ones', () => {
    const r = report();
    expect(levelCell(r.rows[0]!)).toBe('Average +18 dB, maximum +31 dB re quiet baseline');
    expect(levelCell(r.rows[1]!)).toBe(
      'Average +13 dB, maximum +20 dB re quiet baseline; low-frequency (C minus A 16 dB)',
    );
    expect(r.rows[2]?.flags).toContain('processing on');
    expect(levelCell(r.rows[3]!)).toBe('Not measured');
    expect(r.rows[0]?.flags).toEqual([]);
  });

  it('never prints an absolute level without a calibration', () => {
    const html = reportHtml(report());
    expect(html).not.toMatch(/dB\(A\)/);
    expect(html).not.toMatch(/dB SPL/);
    expect(html).not.toMatch(/dBFS/);
  });

  it('prints one with its uncertainty when there is a calibration', () => {
    const calibration: Calibration = {
      id: 'cal',
      atUtc: '2026-02-20T20:00:00Z',
      referenceDbA: 60,
      measuredLeqA: -40,
      referenceToleranceDb: 1.5,
      referenceDescription: 'Class 2 meter',
      capture: capture(),
    };
    const r = report({ calibration });
    expect(levelCell(r.rows[0]!)).toContain('estimated 60 dB(A) \u00b1 4 dB');
    // Not for the entry with gain control on.
    expect(levelCell(r.rows[2]!)).not.toContain('dB(A)');
    expect(methodParagraphs(r).join(' ')).toMatch(
      /one-point calibration.*Class 2 meter.*not a certified measurement/,
    );
  });

  it('states the method and its limits before any figures', () => {
    const html = reportHtml(report());
    const method = html.indexOf('How this log was made, and its limits');
    const summary = html.indexOf('<h2>Summary</h2>');
    expect(method).toBeGreaterThan(0);
    expect(method).toBeLessThan(summary);
    const text = methodParagraphs(report()).join(' ');
    expect(text).toMatch(/A phone is not a sound level meter/);
    expect(text).toMatch(/not sound pressure levels/);
    expect(text).toMatch(/They do not show that a rule was broken/);
    expect(text).toMatch(/3 of the 4 entries were made while the sound was happening/);
    expect(text).toMatch(/The clock was not checked against an outside source/);
  });

  it('reports the clock check when there was one', () => {
    const incidents = sampleLog().incidents;
    incidents[0] = {
      ...(incidents[0] as Incident),
      clockCheck: { skewMs: -1400, atUtc: '2026-03-02T14:02:01Z' },
    };
    expect(methodParagraphs(report({ incidents })).join(' ')).toMatch(
      /For 1 entry the app compared the clock.*largest difference was 1 s/,
    );
  });

  it('escapes everything the user typed', () => {
    const html = reportHtml(report());
    expect(html).toContain('=SUM(A1) &lt;b&gt;drilling&lt;/b&gt; &amp; &quot;banging&quot;');
    expect(html).not.toContain('<b>drilling</b>');
    const hostile = report({
      incidents: [
        incident('2026-03-02', '06:02', 7, {
          place: '<img src=x onerror=alert(1)>',
          sourceDescription: '"><script>alert(1)</script>',
        }),
      ],
    });
    const out = reportHtml(hostile);
    expect(out).not.toMatch(/<script|<img/);
  });

  it('counts by time of day and cites the rules the counts rest on', () => {
    const r = report();
    const html = reportHtml(r);
    expect(r.hours[6]?.started).toBe(2);
    expect(html).toContain('Entries that began in night hours');
    expect(html).toContain('Monday to Friday: before 7 am and from 10 pm');
    expect(html).toContain('Noise Control By-law No. 6555');
    expect(html).toContain('https://bylaws.vancouver.ca/6555c.PDF');
    expect(html).toContain('Read 2026-12-24');
    expect(html).toContain('<svg class="chart"');
    expect(html.match(/This is information, not legal advice\./g)).toHaveLength(1);
  });

  it('lists clips with their checksums and does not embed them', async () => {
    const incidents = sampleLog().incidents;
    incidents[0] = await withClip(incidents[0] as Incident, new Uint8Array([1, 2, 3]));
    const html = reportHtml(report({ incidents }));
    expect(html).toContain('<h2>Audio clips</h2>');
    expect(html).toContain('2026-03-02_060200_clip-inc.m4a');
    expect(html).toContain(await sha256Hex(new Uint8Array([1, 2, 3])));
    expect(html).toContain('2026-03-02 06:02:12');
    expect(html).not.toMatch(/<audio|data:audio/);
    expect(reportHtml(report())).not.toContain('<h2>Audio clips</h2>');
  });

  it('is sober: no exclamation marks, no adjectives about anyone', () => {
    const text = reportHtml(report()).replace(/<[^>]+>/g, ' ');
    expect(text).not.toMatch(/!/);
    expect(text).not.toMatch(
      /\b(unbearable|outrageous|inconsiderate|harass|violat(ed|ion)|illegal(ly)?|offender|perpetrator)\b/i,
    );
  });

  it('says so when the period is empty', () => {
    const r = report({ incidents: [] });
    expect(reportHtml(r)).toContain('No entries were logged in this period.');
    expect(factLines(r)).toEqual(['No entries were logged from 2026-03-01 to 2026-03-31.']);
  });

  it('makes a standalone page that needs nothing else', () => {
    const page = standaloneReport(report(), '.report{color:black}');
    expect(page).toMatch(/^<!doctype html>/);
    expect(page).toContain('<style>\n.report{color:black}');
    expect(page).not.toMatch(/<script|<link|src="http/);
    expect(page).toContain('<title>Noise log 2026-03-01 to 2026-03-31</title>');
  });

  it('gives the facts as plain lines for a letter', () => {
    const lines = factLines(report());
    expect(lines[0]).toBe('Period: 2026-03-01 to 2026-03-31 (31 days).');
    expect(lines[1]).toBe(
      'Entries: 4, on 4 of those days. 3 were logged while the sound was happening; 1 was written afterwards from memory.',
    );
    expect(lines.join('\n')).toMatch(/4 of 4 entries began in the night hours/);
    expect(lines.join('\n')).toMatch(
      /3 of 3 construction entries include time outside the hours.*57 min in all/,
    );
    expect(lines.join('\n')).toMatch(
      /averaged 13 to 18 dB above the comparison level\. These are relative figures from an uncalibrated phone/,
    );
    expect(lines.join('\n')).toMatch(/1 measured entry was marked low-frequency/);
  });
});
