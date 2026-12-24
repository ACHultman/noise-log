import { clipFileName } from './archive.ts';
import {
  type Baseline,
  CATEGORY_LABEL,
  type Calibration,
  EFFECT_LABEL,
  type Incident,
  type Profile,
} from './model.ts';
import { type LevelDescription, describeLevel, processing } from './relative.ts';
import type { DayKind, Jurisdiction, Rule, Schedule } from './rules/types.ts';
import {
  type Classified,
  type HourBucket,
  type Period,
  type Totals,
  byHour,
  classify,
  inPeriod,
  totals,
} from './summary.ts';
import { clock12, duration, hhmm, isoDate, localParts, longDate, offsetLabel } from './time.ts';

/**
 * The report: one dated document for a period. Built as data first, so the
 * tests can check what it says, then rendered to markup. The wording is
 * deliberately flat. It says what was logged and how; it draws no conclusions
 * about anyone.
 */

export interface ReportRow {
  incident: Incident;
  number: number;
  date: string;
  start: string;
  end: string;
  duration: string;
  classified: Classified;
  level: LevelDescription | null;
  /** Short tags for the level column, e.g. "input clipped". Explained in the legend. */
  flags: string[];
  clipFile: string | null;
}

export interface Report {
  period: Period;
  generatedUtc: string;
  /** Offset used to print the "prepared" time. */
  generatedOffsetMinutes: number;
  appVersion: string;
  profile: Profile;
  jurisdiction: Jurisdiction;
  rows: ReportRow[];
  totals: Totals;
  hours: HourBucket[];
  baselines: number;
  calibration: Calibration | null;
  /** Distinct UTC offsets among the entries, for the note on time. */
  offsets: number[];
  /** Largest clock difference found where the clock was checked, ms. Null if never checked. */
  worstClockSkewMs: number | null;
  clockChecked: number;
}

export interface ReportInput {
  incidents: readonly Incident[];
  baselines: readonly Baseline[];
  calibration: Calibration | null;
  profile: Profile;
  period: Period;
  jurisdiction: Jurisdiction;
  appVersion: string;
  now: Date;
  nowOffsetMinutes: number;
}

function flagsFor(incident: Incident, level: LevelDescription | null): string[] {
  const flags: string[] = [];
  if (incident.kind === 'manual') return flags;
  if (incident.capture !== null) {
    const p = processing(incident.capture).overall;
    if (p === 'on') flags.push('processing on');
    if (p === 'unknown') flags.push('processing not reported');
  }
  if (incident.level !== null && incident.level.clippedSamples > 0) flags.push('input clipped');
  if (
    incident.level !== null &&
    incident.wallSeconds !== null &&
    incident.wallSeconds > 5 &&
    incident.level.seconds < 0.95 * incident.wallSeconds
  ) {
    flags.push('capture interrupted');
  }
  if (level?.basis === 'own-background') flags.push('no baseline');
  return flags;
}

export function buildReport(input: ReportInput): Report {
  const incidents = inPeriod(input.incidents, input.period);
  const rows = incidents.map((incident, index): ReportRow => {
    const start = localParts(Date.parse(incident.startUtc), incident.utcOffsetMinutes);
    const end = localParts(Date.parse(incident.endUtc), incident.utcOffsetMinutes);
    const level = describeLevel(incident, input.baselines, input.calibration);
    return {
      incident,
      number: index + 1,
      date: longDate(start),
      start: hhmm(start),
      end: isoDate(end) === isoDate(start) ? hhmm(end) : `${hhmm(end)} (${longDate(end)})`,
      duration: duration(incident.durationSeconds),
      classified: classify(incident, input.jurisdiction),
      level,
      flags: flagsFor(incident, level),
      clipFile: clipFileName(incident),
    };
  });
  const skews = incidents.flatMap((i) =>
    i.clockCheck === null ? [] : [Math.abs(i.clockCheck.skewMs)],
  );
  return {
    period: input.period,
    generatedUtc: input.now.toISOString(),
    generatedOffsetMinutes: input.nowOffsetMinutes,
    appVersion: input.appVersion,
    profile: input.profile,
    jurisdiction: input.jurisdiction,
    rows,
    totals: totals(incidents, input.period, input.jurisdiction),
    hours: byHour(incidents),
    baselines: input.baselines.length,
    calibration: input.calibration,
    offsets: [...new Set(incidents.map((i) => i.utcOffsetMinutes))].sort((a, b) => a - b),
    worstClockSkewMs: skews.length === 0 ? null : Math.max(...skews),
    clockChecked: skews.length,
  };
}

// ---- wording ---------------------------------------------------------------

const DAY_LABEL: Record<DayKind, string> = {
  weekday: 'Monday to Friday',
  saturday: 'Saturday',
  'sunday-holiday': 'Sunday and holidays',
};

/** "10 pm to 7 am" style description of a schedule's windows on one kind of day. */
export function describeWindows(schedule: Schedule, kind: DayKind): string {
  const windows = schedule.windows[kind];
  if (windows.length === 0) return 'none';
  if (windows.length === 1 && windows[0]?.start === 0 && windows[0].end === 1440) return 'all day';
  // A window ending at midnight and one starting at midnight are one night.
  const late = windows.find((w) => w.end === 1440 && w.start > 0);
  const early = windows.find((w) => w.start === 0 && w.end < 1440);
  const rest = windows.filter((w) => w !== late && w !== early);
  const parts = rest.map((w) => `${clock12(w.start)} to ${clock12(w.end)}`);
  if (late !== undefined && early !== undefined)
    parts.push(`before ${clock12(early.end)} and from ${clock12(late.start)}`);
  else if (late !== undefined) parts.push(`from ${clock12(late.start)}`);
  else if (early !== undefined) parts.push(`before ${clock12(early.end)}`);
  return parts.join(', ');
}

export function describeSchedule(schedule: Schedule): string {
  return (['weekday', 'saturday', 'sunday-holiday'] as const)
    .map((kind) => `${DAY_LABEL[kind]}: ${describeWindows(schedule, kind)}`)
    .join('. ');
}

export function levelCell(row: ReportRow): string {
  const { incident, level } = row;
  if (incident.kind === 'manual' || level === null) return 'Not measured';
  const parts: string[] = [];
  if (level.aboveDb === null) parts.push('Measured; nothing to compare with');
  else {
    const what = level.basis === 'baseline' ? 'quiet baseline' : 'own background';
    parts.push(
      `Average ${signed(level.aboveDb)} dB, maximum ${signed(level.maxAboveDb ?? 0)} dB re ${what}`,
    );
  }
  if (level.lowFrequency) parts.push(`low-frequency (C minus A ${level.cMinusA} dB)`);
  if (level.absolute !== null) {
    parts.push(`estimated ${level.absolute.dbA} dB(A) \u00b1 ${level.absolute.uncertaintyDb} dB`);
  }
  return parts.join('; ');
}

const signed = (n: number): string => (n > 0 ? `+${n}` : n < 0 ? `\u2212${Math.abs(n)}` : '0');

export const FLAG_LEGEND: Record<string, string> = {
  'processing on':
    'The browser reported automatic gain control, noise suppression or echo cancellation switched on. Level differences for this entry are compressed and should not be relied on.',
  'processing not reported':
    'The browser did not say whether it was altering the microphone signal. Level differences may be smaller than they really were.',
  'input clipped':
    'The microphone input reached its maximum. The real level was higher than recorded.',
  'capture interrupted':
    'The browser paused the microphone for part of the entry. Times are complete; levels cover only part of it.',
  'no baseline':
    'No comparable quiet recording existed, so the comparison is with the quietest tenth of the entry itself. If the noise never paused, this understates it.',
};

export function methodParagraphs(report: Report): string[] {
  const t = report.totals;
  const out: string[] = [];
  out.push(
    `This log was kept with noise-log, a web app that runs on a phone and stores everything on that phone. ${t.measured} of the ${t.incidents} ${t.incidents === 1 ? 'entry was' : 'entries were'} made while the sound was happening, with the microphone on (marked "measured"). ${t.manual} ${t.manual === 1 ? 'was' : 'were'} typed in afterwards from memory (marked "from memory"); the time each of those was entered is recorded.`,
  );
  const offsets = report.offsets.map(offsetLabel).join(' and ');
  out.push(
    `Times are the phone's clock${offsets === '' ? '' : `, local time (${offsets})`}. ` +
      (report.worstClockSkewMs === null
        ? 'The clock was not checked against an outside source.'
        : `For ${report.clockChecked} ${report.clockChecked === 1 ? 'entry' : 'entries'} the app compared the clock with the time reported by its web server; the largest difference was ${Math.max(1, Math.round(report.worstClockSkewMs / 1000))} s. That check is good to about two seconds.`) +
      ' Durations of measured entries are timed by the phone and do not depend on the clock being right.',
  );
  if (t.measured > 0) {
    out.push(
      'A phone is not a sound level meter. Its microphone is not calibrated, and the phone and browser may alter the signal. The levels in this log are therefore not sound pressure levels, and they cannot be set against a decibel limit in a by-law. What a phone can show is a difference: how much stronger the microphone signal was during an entry than ' +
        (report.baselines > 0
          ? 'during a recording of the same room when quiet (the "quiet baseline"), made with the same phone.'
          : 'in the quietest tenth of the same entry.') +
        ' Differences are given in decibels.',
    );
    out.push(
      '"Average" is the A-weighted equivalent continuous level (LAeq) over the entry. "Maximum" is the highest A-weighted level with fast (125 ms) time weighting (LAFmax). A-weighting discounts low frequencies heavily, so entries where the C-weighted level is 10 dB or more above the A-weighted level are marked "low-frequency": for those, the A-weighted figures understate what was heard. Phones are also at their least accurate at low frequencies.',
    );
    out.push(
      'The app asks the browser to switch off automatic gain control, noise suppression and echo cancellation, then records what the browser says it did. Entries where processing was on, or not reported, are flagged. No audio is kept unless the person chose to keep a clip of up to 30 seconds.',
    );
    if (report.calibration !== null) {
      out.push(
        `Estimates in dB(A) appear only where a one-point calibration applies. The calibration was made on ${isoDate(localParts(Date.parse(report.calibration.atUtc), report.generatedOffsetMinutes))} against: ${report.calibration.referenceDescription || 'a reference meter'} (stated tolerance \u00b1${report.calibration.referenceToleranceDb} dB). The stated uncertainty combines that tolerance with an allowance of 3 dB for the phone. It is an estimate, not a certified measurement.`,
      );
    }
  }
  out.push(
    `Counts by time of day use the hours in the ${report.jurisdiction.name} rules cited at the end. They show when the logged sounds occurred. They do not show that a rule was broken; that is for the city, a strata council, a landlord or a tribunal to decide.`,
  );
  return out;
}

export function citedRules(report: Report): Rule[] {
  const ids = new Set([
    report.jurisdiction.quietHours.ruleId,
    report.jurisdiction.constructionHours.ruleId,
    report.jurisdiction.holidays.ruleId,
  ]);
  return report.jurisdiction.rules.filter((r) => ids.has(r.id));
}

// ---- markup ----------------------------------------------------------------

export function esc(s: string | number): string {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function hourChart(report: Report): string {
  const W = 720;
  const H = 220;
  const left = 44;
  const bottom = 30;
  const top = 12;
  const plotW = W - left - 8;
  const plotH = H - bottom - top;
  const slot = plotW / 24;
  const maxMinutes = Math.max(1, ...report.hours.map((b) => b.seconds / 60));
  // A round number for the top of the axis.
  const step =
    [1, 2, 5, 10, 15, 30, 60, 120, 240, 480, 960].find((s) => maxMinutes / s <= 4) ?? 1440;
  const axisMax = Math.ceil(maxMinutes / step) * step;
  const y = (minutes: number): number => top + plotH - (minutes / axisMax) * plotH;
  const parts: string[] = [];
  parts.push(
    `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Bar chart of logged minutes by hour of day. The same figures are in the table below.">`,
  );
  for (const w of report.jurisdiction.quietHours.windows.weekday) {
    const x = left + (w.start / 60) * slot;
    parts.push(
      `<rect class="chart-night" x="${x.toFixed(1)}" y="${top}" width="${(((w.end - w.start) / 60) * slot).toFixed(1)}" height="${plotH}"/>`,
    );
  }
  for (let v = 0; v <= axisMax; v += step) {
    parts.push(
      `<line class="chart-grid" x1="${left}" x2="${W - 8}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/>`,
    );
    parts.push(
      `<text class="chart-label" x="${left - 6}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end">${v}</text>`,
    );
  }
  for (const b of report.hours) {
    const minutes = b.seconds / 60;
    if (minutes > 0) {
      const barY = y(minutes);
      parts.push(
        `<rect class="chart-bar" x="${(left + b.hour * slot + 2).toFixed(1)}" y="${barY.toFixed(1)}" width="${(slot - 4).toFixed(1)}" height="${(top + plotH - barY).toFixed(1)}"/>`,
      );
    }
    if (b.hour % 3 === 0) {
      parts.push(
        `<text class="chart-label" x="${(left + b.hour * slot + slot / 2).toFixed(1)}" y="${H - 10}" text-anchor="middle">${String(b.hour).padStart(2, '0')}</text>`,
      );
    }
  }
  parts.push(
    `<text class="chart-label" x="${left}" y="${top - 2}" text-anchor="start">minutes</text>`,
  );
  parts.push('</svg>');
  return parts.join('');
}

function row(cells: (string | number)[], tag: 'td' | 'th' = 'td'): string {
  return `<tr>${cells.map((c) => `<${tag}${tag === 'th' ? ' scope="col"' : ''}>${c}</${tag}>`).join('')}</tr>`;
}

function kv(pairs: [string, string | number][]): string {
  return `<table class="kv"><tbody>${pairs
    .map(([k, v]) => `<tr><th scope="row">${esc(k)}</th><td>${esc(v)}</td></tr>`)
    .join('')}</tbody></table>`;
}

function ruleBlock(rule: Rule): string {
  const s = rule.source;
  return `<li><strong>${esc(rule.heading)}.</strong> ${esc(rule.summary)} <q>${esc(rule.quote)}</q> <span class="cite">${esc(s.title)}, ${esc(s.section)}. <a href="${esc(s.url)}">${esc(s.url)}</a>. Read ${esc(s.readOn)}${s.currentTo === null ? '' : `; the source describes itself as ${esc(s.currentTo)}`}.</span></li>`;
}

/** The report as an HTML fragment: one <article>. Every value is escaped. */
export function reportHtml(report: Report): string {
  const t = report.totals;
  const j = report.jurisdiction;
  const prepared = localParts(Date.parse(report.generatedUtc), report.generatedOffsetMinutes);
  const flagsUsed = [...new Set(report.rows.flatMap((r) => r.flags))];
  const clips = report.rows.filter((r) => r.clipFile !== null);
  const out: string[] = [];

  out.push('<article class="report">');
  out.push('<header>');
  out.push('<h1>Noise log</h1>');
  out.push(
    `<p class="lede">${esc(report.period.from)} to ${esc(report.period.to)}. Prepared ${esc(longDate(prepared))} at ${esc(hhmm(prepared))} (${esc(offsetLabel(report.generatedOffsetMinutes))}).</p>`,
  );
  const who: [string, string][] = [];
  if (report.profile.name !== '') who.push(['Kept by', report.profile.name]);
  if (report.profile.address !== '') who.push(['Where', report.profile.address]);
  if (who.length > 0) out.push(kv(who));
  out.push('</header>');

  out.push('<section><h2>How this log was made, and its limits</h2>');
  for (const p of methodParagraphs(report)) out.push(`<p>${esc(p)}</p>`);
  out.push('</section>');

  out.push('<section><h2>Summary</h2>');
  if (t.incidents === 0) {
    out.push('<p>No entries were logged in this period.</p>');
  } else {
    const pairs: [string, string | number][] = [
      ['Entries', `${t.incidents} (${t.measured} measured, ${t.manual} from memory)`],
      ['Days with at least one entry', `${t.daysWithIncidents} of ${t.daysInPeriod}`],
      ['Total logged time', duration(t.totalSeconds)],
      ['Longest entry', duration(t.longestSeconds)],
      ['Median entry', duration(t.medianSeconds)],
      ['Entries that began in night hours', `${t.startedInQuietHours} of ${t.incidents}`],
      ['Logged time within night hours', duration(t.quietSeconds)],
    ];
    if (t.constructionIncidents > 0) {
      pairs.push(
        [
          'Construction entries with time outside permitted construction hours',
          `${t.constructionOutsideHours} of ${t.constructionIncidents}`,
        ],
        ['Construction time outside those hours', duration(t.constructionOutsideSeconds)],
      );
    }
    pairs.push(['Entries with an audio clip kept', t.withClip]);
    out.push(kv(pairs));
    out.push(
      `<p class="note">Night hours, as the ${esc(j.name)} by-law defines them: ${esc(describeSchedule(j.quietHours))}. Hours in which it permits construction noise: ${esc(describeSchedule(j.constructionHours))}. Sources are at the end.</p>`,
    );
    out.push('<table class="data"><thead>');
    out.push(row(['Kind of sound', 'Entries', 'Total time'], 'th'));
    out.push('</thead><tbody>');
    for (const c of t.byCategory)
      out.push(row([esc(CATEGORY_LABEL[c.category]), c.incidents, esc(duration(c.seconds))]));
    out.push('</tbody></table>');
  }
  out.push('</section>');

  if (t.incidents > 0) {
    out.push('<section><h2>By time of day</h2>');
    out.push(hourChart(report));
    out.push(
      `<p class="note">Logged minutes in each hour of the day, all days together. The shaded band is the by-law's night hours on a weekday.</p>`,
    );
    out.push('<table class="data hours"><thead>');
    out.push(row(['Hour', 'Entries begun', 'Logged time'], 'th'));
    out.push('</thead><tbody>');
    for (const b of report.hours) {
      if (b.started === 0 && b.seconds === 0) continue;
      out.push(row([`${String(b.hour).padStart(2, '0')}:00`, b.started, esc(duration(b.seconds))]));
    }
    out.push('</tbody></table></section>');

    out.push('<section><h2>Entries</h2>');
    out.push('<table class="data entries"><thead>');
    out.push(
      row(
        ['No.', 'Date', 'Start', 'End', 'Length', 'What and where', 'Level (relative)', 'Notes'],
        'th',
      ),
    );
    out.push('</thead><tbody>');
    for (const r of report.rows) {
      const i = r.incident;
      const what = [
        CATEGORY_LABEL[i.category],
        i.kind === 'measured'
          ? 'measured'
          : `from memory${i.timesEstimated ? ', times estimated' : ''}`,
        i.place === '' ? null : `in: ${i.place}`,
        i.windows === 'unknown' ? null : `windows ${i.windows}`,
        i.sourceDescription === '' ? null : `seemed to come from: ${i.sourceDescription}`,
      ].filter((x): x is string => x !== null);
      const notes = [
        i.note,
        i.effects.length > 0
          ? `Effect: ${i.effects.map((e) => EFFECT_LABEL[e].toLowerCase()).join(', ')}.`
          : '',
        i.loudness === null ? '' : `Seemed ${i.loudness} of 5 for loudness.`,
        r.classified.startedInQuietHours ? 'Began in night hours.' : '',
        r.classified.outsideConstructionSeconds !== null &&
        r.classified.outsideConstructionSeconds > 0
          ? `${duration(r.classified.outsideConstructionSeconds)} outside permitted construction hours.`
          : '',
        i.kind === 'manual'
          ? `Entered ${isoDate(localParts(Date.parse(i.createdUtc), i.utcOffsetMinutes))} ${hhmm(localParts(Date.parse(i.createdUtc), i.utcOffsetMinutes))}.`
          : '',
        r.clipFile === null ? '' : 'Clip kept.',
      ].filter((x) => x !== '');
      const level =
        esc(levelCell(r)) +
        (r.flags.length > 0 ? ` <span class="flags">[${esc(r.flags.join('; '))}]</span>` : '');
      out.push(
        row([
          r.number,
          esc(r.date),
          esc(r.start),
          esc(r.end),
          esc(r.duration),
          esc(what.join('; ')),
          level,
          esc(notes.join(' ')),
        ]),
      );
    }
    out.push('</tbody></table>');
    if (flagsUsed.length > 0) {
      out.push('<dl class="legend">');
      for (const f of flagsUsed)
        out.push(`<dt>${esc(f)}</dt><dd>${esc(FLAG_LEGEND[f] ?? '')}</dd>`);
      out.push('</dl>');
    }
    out.push('</section>');
  }

  if (clips.length > 0) {
    out.push('<section><h2>Audio clips</h2>');
    out.push(
      '<p>These clips are listed, not attached. Each is the unedited file the phone recorded. The SHA-256 lets a file be matched to this list. A clip shows what a sound was like. It does not show how loud it was in the room: playback volume is whatever the listener sets.</p>',
    );
    out.push('<table class="data clips"><thead>');
    out.push(
      row(
        ['Entry', 'File', 'Recorded from', 'Length', 'What it is a recording of', 'SHA-256'],
        'th',
      ),
    );
    out.push('</thead><tbody>');
    for (const r of clips) {
      const clip = r.incident.clip;
      if (clip === null) continue;
      const at = localParts(
        Date.parse(r.incident.startUtc) + clip.offsetSeconds * 1000,
        r.incident.utcOffsetMinutes,
      );
      out.push(
        row([
          r.number,
          esc((r.clipFile ?? '').replace(/^clips\//, '')),
          esc(`${isoDate(at)} ${hhmm(at)}:${String(at.second).padStart(2, '0')}`),
          esc(duration(clip.seconds)),
          esc(
            `${CATEGORY_LABEL[r.incident.category]}${r.incident.place === '' ? '' : `, heard in: ${r.incident.place}`}`,
          ),
          `<code>${esc(clip.sha256)}</code>`,
        ]),
      );
    }
    out.push('</tbody></table></section>');
  }

  out.push('<section><h2>Rules referred to</h2><ul class="rules">');
  for (const rule of citedRules(report)) out.push(ruleBlock(rule));
  out.push('</ul>');
  out.push('<p class="note">This is information, not legal advice.</p></section>');

  out.push('<section class="declaration"><h2>Declaration</h2>');
  out.push(
    '<p>I kept this log myself. The entries are true to the best of my knowledge. Entries marked "from memory" were written after the event.</p>',
  );
  out.push(
    '<p class="sign">Name: ______________________________ &nbsp; Signature: ______________________________ &nbsp; Date: ______________</p>',
  );
  out.push('</section>');
  out.push(
    `<footer><p>Made with noise-log ${esc(report.appVersion)}. Nothing in this log was uploaded by the app.</p></footer>`,
  );
  out.push('</article>');
  return out.join('\n');
}

/** A complete HTML document that prints well and needs nothing else. */
export function standaloneReport(report: Report, css: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Noise log ${esc(report.period.from)} to ${esc(report.period.to)}</title>
<style>
${css}
</style>
</head>
<body class="standalone">
${reportHtml(report)}
</body>
</html>
`;
}

/**
 * The facts of a period as plain lines, for a covering letter. Each line is
 * something the log itself shows. Nothing here characterises anyone.
 */
export function factLines(report: Report): string[] {
  const t = report.totals;
  const j = report.jurisdiction;
  if (t.incidents === 0)
    return [`No entries were logged from ${report.period.from} to ${report.period.to}.`];
  const lines = [
    `Period: ${report.period.from} to ${report.period.to} (${t.daysInPeriod} days).`,
    `Entries: ${t.incidents}, on ${t.daysWithIncidents} of those days. ${t.measured} ${t.measured === 1 ? 'was' : 'were'} logged while the sound was happening; ${t.manual} ${t.manual === 1 ? 'was' : 'were'} written afterwards from memory.`,
    `Total logged time: ${duration(t.totalSeconds)}. Longest entry: ${duration(t.longestSeconds)}. Median: ${duration(t.medianSeconds)}.`,
    `${t.startedInQuietHours} of ${t.incidents} entries began in the night hours of the ${j.name} by-law (${describeSchedule(j.quietHours)}). Logged time within those hours: ${duration(t.quietSeconds)}.`,
  ];
  if (t.constructionIncidents > 0) {
    lines.push(
      `${t.constructionOutsideHours} of ${t.constructionIncidents} construction entries include time outside the hours the by-law permits construction noise (${describeSchedule(j.constructionHours)}), ${duration(t.constructionOutsideSeconds)} in all.`,
    );
  }
  lines.push(
    `By kind: ${t.byCategory.map((c) => `${CATEGORY_LABEL[c.category].toLowerCase()} ${c.incidents}`).join(', ')}.`,
  );
  const compared = report.rows.filter(
    (r) =>
      r.level?.aboveDb !== null &&
      r.level?.aboveDb !== undefined &&
      r.flags.every((f) => f !== 'processing on'),
  );
  if (compared.length > 0) {
    const values = compared.map((r) => r.level?.aboveDb ?? 0).sort((a, b) => a - b);
    lines.push(
      `For ${compared.length} measured entries the phone's microphone signal averaged ${values[0]} to ${values[values.length - 1]} dB above the comparison level. These are relative figures from an uncalibrated phone, not sound pressure levels.`,
    );
  }
  const low = report.rows.filter((r) => r.level?.lowFrequency === true).length;
  if (low > 0)
    lines.push(
      `${low} measured ${low === 1 ? 'entry was' : 'entries were'} marked low-frequency (C-weighted level 10 dB or more above A-weighted).`,
    );
  if (t.withClip > 0)
    lines.push(
      `Audio clips of up to 30 seconds were kept for ${t.withClip} ${t.withClip === 1 ? 'entry' : 'entries'}.`,
    );
  return lines;
}
