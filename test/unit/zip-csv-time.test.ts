import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { csv, csvCell, parseCsv } from '../../src/core/csv.ts';
import {
  clock12,
  duration,
  hhmm,
  isoDate,
  isoLocal,
  localParts,
  longDate,
  offsetLabel,
} from '../../src/core/time.ts';
import { ZipError, crc32, unzip, zip } from '../../src/core/zip.ts';

const text = (s: string): Uint8Array => new TextEncoder().encode(s);

describe('zip', () => {
  it('computes the standard CRC-32 check value', () => {
    expect(crc32(text('123456789'))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });

  it('round-trips names and bytes, including non-ASCII names and empty files', () => {
    const entries = [
      { name: 'noise-log.json', data: text('{"a":1}') },
      { name: 'clips/2026-03-01_060211_abc.m4a', data: new Uint8Array([0, 1, 2, 255, 254]) },
      { name: 'notes/caf\u00e9.txt', data: text('\u00e9') },
      { name: 'empty.bin', data: new Uint8Array() },
    ];
    const out = unzip(zip(entries, new Date(2026, 2, 1, 6, 2, 11)));
    expect(out.map((e) => e.name)).toEqual(entries.map((e) => e.name));
    out.forEach((e, i) => {
      expect(Array.from(e.data)).toEqual(Array.from(entries[i]?.data ?? []));
    });
  });

  it('writes a file the system unzip tool accepts and extracts identically', () => {
    const dir = mkdtempSync(join(tmpdir(), 'noise-log-zip-'));
    const file = join(dir, 'a.zip');
    const payload = new Uint8Array(5000).map((_, i) => (i * 31) % 256);
    writeFileSync(
      file,
      zip([
        { name: 'log.json', data: text('{"ok":true}') },
        { name: 'clips/a.bin', data: payload },
      ]),
    );
    let listing: string;
    try {
      listing = execFileSync('unzip', ['-t', file]).toString();
    } catch (error) {
      // No unzip on this machine (Windows runners). The round-trip test above still holds.
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw error;
    }
    expect(listing).toMatch(/No errors detected/);
    execFileSync('unzip', ['-q', file, '-d', join(dir, 'out')]);
    expect(readFileSync(join(dir, 'out', 'log.json'), 'utf8')).toBe('{"ok":true}');
    expect(Array.from(readFileSync(join(dir, 'out', 'clips', 'a.bin')))).toEqual(
      Array.from(payload),
    );
  });

  it('refuses names that would escape a directory, and duplicate names', () => {
    expect(() => zip([{ name: '../x', data: text('x') }])).toThrow(ZipError);
    expect(() => zip([{ name: '/etc/x', data: text('x') }])).toThrow(ZipError);
    expect(() =>
      zip([
        { name: 'a', data: text('x') },
        { name: 'a', data: text('y') },
      ]),
    ).toThrow(ZipError);
  });

  it('detects a changed byte by its checksum', () => {
    const bytes = zip([{ name: 'a.txt', data: text('hello world') }]);
    const at = bytes.indexOf(text('hello')[0] as number, 30);
    bytes[at] = (bytes[at] as number) ^ 1;
    expect(() => unzip(bytes)).toThrow(/checksum/);
  });

  it('says so when given something that is not a ZIP, or a truncated one', () => {
    expect(() => unzip(text('not a zip at all, just some text that is long enough'))).toThrow(
      ZipError,
    );
    const bytes = zip([{ name: 'a.txt', data: text('hello world') }]);
    expect(() => unzip(bytes.slice(0, bytes.length - 10))).toThrow(ZipError);
  });

  it('refuses a compressed entry by name instead of returning garbage', () => {
    const bytes = zip([{ name: 'a.txt', data: text('hello world') }]);
    const view = new DataView(bytes.buffer);
    // Flip the method field in the central directory to 8 (deflate).
    for (let i = 0; i < bytes.length - 4; i++) {
      if (view.getUint32(i, true) === 0x02014b50) view.setUint16(i + 10, 8, true);
    }
    expect(() => unzip(bytes)).toThrow(/a\.txt is compressed/);
  });
});

describe('csv', () => {
  it('quotes commas, quotes and newlines', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('two\nlines')).toBe('"two\nlines"');
    expect(csvCell(null)).toBe('');
    expect(csvCell(-12.5)).toBe('-12.5');
  });

  it('defuses cells a spreadsheet would run as a formula, but not numbers', () => {
    expect(csvCell('=HYPERLINK("http://x","y")')).toBe('"\'=HYPERLINK(""http://x"",""y"")"');
    expect(csvCell('+1 604 555 0100')).toBe("'+1 604 555 0100");
    expect(csvCell('-not a number')).toBe("'-not a number");
    expect(csvCell('@handle')).toBe("'@handle");
    expect(csvCell(-3)).toBe('-3');
  });

  it('round-trips through the parser', () => {
    const rows = [
      ['id', 'note'],
      ['1', 'Drilling, then "banging"\nfor an hour'],
      ['2', ''],
    ];
    expect(parseCsv(csv(rows))).toEqual(rows);
  });
});

describe('time', () => {
  // 2026-03-02T14:02:11Z is 06:02:11 in Vancouver in winter (UTC-8).
  const ms = Date.parse('2026-03-02T14:02:11Z');

  it('works out local wall-clock time from UTC and an offset, whatever zone the machine is in', () => {
    const p = localParts(ms, -480);
    expect(isoDate(p)).toBe('2026-03-02');
    expect(hhmm(p)).toBe('06:02');
    expect(p.weekday).toBe(1);
    expect(p.minuteOfDay).toBe(362);
    expect(longDate(p)).toBe('Mon 2 Mar 2026');
    expect(isoLocal(ms, -480)).toBe('2026-03-02T06:02:11-08:00');
  });

  it('crosses midnight and the date line correctly', () => {
    expect(isoDate(localParts(Date.parse('2026-01-01T03:30:00Z'), -480))).toBe('2025-12-31');
    expect(isoDate(localParts(Date.parse('2026-01-01T20:30:00Z'), 570))).toBe('2026-01-02');
  });

  it('labels offsets, including half hours', () => {
    expect(offsetLabel(-480)).toBe('UTC-08:00');
    expect(offsetLabel(330)).toBe('UTC+05:30');
    expect(offsetLabel(0)).toBe('UTC+00:00');
  });

  it('writes durations and clock times the way a person would', () => {
    expect(duration(45)).toBe('45 s');
    expect(duration(420)).toBe('7 min');
    expect(duration(750)).toBe('12 min 30 s');
    expect(duration(3900)).toBe('1 h 05 min');
    expect(clock12(22 * 60)).toBe('10 pm');
    expect(clock12(7 * 60 + 30)).toBe('7:30 am');
    expect(clock12(0)).toBe('12 am');
    expect(clock12(12 * 60)).toBe('12 pm');
  });
});
