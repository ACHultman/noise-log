import {
  type ClipFile,
  incidentsCsv,
  newArchive,
  packArchive,
  unpackArchive,
} from '../../core/archive.ts';
import { ArchiveError } from '../../core/model.ts';
import { buildReport, factLines, reportHtml, standaloneReport } from '../../core/report.ts';
import { getJurisdiction } from '../../core/rules/index.ts';
import { localDate } from '../../core/summary.ts';
import { isoDate, localParts } from '../../core/time.ts';
import { ZipError } from '../../core/zip.ts';
import {
  getCalibration,
  getClip,
  getSettings,
  importAll,
  listBaselines,
  listIncidents,
  updateSettings,
} from '../db.ts';
import { announce, download, h } from '../dom.ts';
import type { Cleanup } from '../main.ts';
import reportCss from '../report.css?raw';
import { APP_VERSION, confirmDialog, errorCard, field, offsetMinutesAt } from '../ui.ts';

// Set when the app is built (vite.config.ts). The released build has the literal `false` here,
// so the bundler drops the other branch and the code it would have loaded.
declare const __CROWD_ON__: boolean;

export async function reportView(main: HTMLElement): Promise<Cleanup | undefined> {
  const [incidents, baselines, calibration, settings] = await Promise.all([
    listIncidents(),
    listBaselines(),
    getCalibration(),
    getSettings(),
  ]);
  const jurisdiction = getJurisdiction(settings.profile.jurisdiction);
  const now = new Date();
  const today = isoDate(localParts(now.getTime(), offsetMinutesAt(now)));
  const daysAgo = (n: number): string =>
    isoDate(localParts(now.getTime() - n * 86_400_000, offsetMinutesAt(now)));
  const earliest = incidents.length === 0 ? today : (incidents.map(localDate).sort()[0] ?? today);
  let profile = settings.profile;

  const from = h('input', {
    type: 'date',
    value: daysAgo(29) < earliest ? earliest : daysAgo(29),
    max: today,
  });
  const to = h('input', { type: 'date', value: today, max: today });
  const name = h('input', {
    type: 'text',
    value: profile.name,
    maxlength: 120,
    autocomplete: 'name',
  });
  const address = h('input', {
    type: 'text',
    value: profile.address,
    maxlength: 240,
    autocomplete: 'street-address',
  });
  const frame = h('div', {
    class: 'report-frame',
    id: 'report-frame',
    tabindex: 0,
    role: 'region',
    'aria-label': 'Report preview',
  });
  const status = h('div', { role: 'status' });

  const build = () =>
    buildReport({
      incidents,
      baselines,
      calibration,
      profile,
      period: { from: from.value || earliest, to: to.value || today },
      jurisdiction,
      appVersion: APP_VERSION,
      now: new Date(),
      nowOffsetMinutes: offsetMinutesAt(new Date()),
    });

  const render = (): void => {
    // reportHtml escapes every value it is given; the markup is ours.
    frame.innerHTML = reportHtml(build());
  };

  const preset = (label: string, fromValue: string): HTMLButtonElement =>
    h(
      'button',
      {
        type: 'button',
        onclick: () => {
          from.value = fromValue;
          to.value = today;
          render();
        },
      },
      label,
    );

  for (const input of [from, to]) input.addEventListener('change', render);
  const saveProfile = (): void => {
    profile = { ...profile, name: name.value.trim(), address: address.value.trim() };
    void updateSettings({ profile });
    render();
  };
  name.addEventListener('change', saveProfile);
  address.addEventListener('change', saveProfile);

  const stamp = (): string => `${from.value}_to_${to.value}`;

  async function backup(): Promise<void> {
    status.replaceChildren();
    try {
      const clips: ClipFile[] = [];
      for (const incident of incidents) {
        if (incident.clip === null) continue;
        const stored = await getClip(incident.clip.id);
        if (stored !== null)
          clips.push({ id: stored.id, mime: stored.mime, data: new Uint8Array(stored.data) });
      }
      const archive = newArchive({ profile, incidents, baselines, calibration }, APP_VERSION);
      const zipped = packArchive(archive, clips, jurisdiction);
      download(
        `noise-log-backup-${today}.zip`,
        zipped as Uint8Array<ArrayBuffer>,
        'application/zip',
      );
      await updateSettings({
        lastExportUtc: new Date().toISOString(),
        lastExportCount: incidents.length,
      });
      status.replaceChildren(
        h(
          'p',
          {},
          `Backup made: ${incidents.length} entries, ${clips.length} clips. Keep the file somewhere other than this phone.`,
        ),
      );
      announce('Backup downloaded.');
    } catch (error) {
      status.replaceChildren(errorCard(error));
    }
  }

  async function restore(file: File): Promise<void> {
    status.replaceChildren();
    try {
      const unpacked = await unpackArchive(new Uint8Array(await file.arrayBuffer()));
      const replace =
        incidents.length === 0
          ? false
          : await confirmDialog(
              'This device already has a log',
              `The backup has ${unpacked.archive.incidents.length} entries. Cancel adds them to the ${incidents.length} here; entries with the same id are overwritten by the backup's copy. Replace deletes what is here first.`,
              'Replace everything here',
            );
      await importAll(
        {
          incidents: unpacked.archive.incidents,
          baselines: unpacked.archive.baselines,
          clips: unpacked.clips.map((c) => ({
            id: c.id,
            mime: c.mime,
            data: c.data.buffer.slice(
              c.data.byteOffset,
              c.data.byteOffset + c.data.byteLength,
            ) as ArrayBuffer,
          })),
          calibration: unpacked.archive.calibration,
        },
        replace ? 'replace' : 'merge',
      );
      if (profile.name === '' && profile.address === '')
        await updateSettings({ profile: unpacked.archive.profile });
      announce('Backup imported.');
      const note =
        unpacked.missingClips.length > 0
          ? ` ${unpacked.missingClips.length} clips listed in the backup were not in the file and were left out.`
          : '';
      sessionStorage.setItem(
        'import-note',
        `Imported ${unpacked.archive.incidents.length} entries and ${unpacked.clips.length} clips.${note}`,
      );
      location.reload();
    } catch (error) {
      status.replaceChildren(
        errorCard(
          error instanceof ArchiveError || error instanceof ZipError
            ? error
            : new Error(
                `The file could not be imported: ${error instanceof Error ? error.message : String(error)}`,
              ),
        ),
      );
    }
  }

  const picker = h('input', {
    type: 'file',
    accept: '.zip,.json,application/zip,application/json',
    class: 'sr-only',
    id: 'import-file',
    'aria-label': 'Choose a backup file to import',
  });
  picker.addEventListener('change', () => {
    const file = picker.files?.[0];
    if (file !== undefined) void restore(file);
    picker.value = '';
  });

  const imported = sessionStorage.getItem('import-note');
  if (imported !== null) {
    sessionStorage.removeItem('import-note');
    status.append(h('p', {}, imported));
  }

  main.append(
    h(
      'div',
      { class: 'no-print' },
      h('h1', {}, 'Report'),
      h(
        'p',
        { class: 'muted' },
        'A plain document for a landlord, a strata council or the city. It states what was logged and how. It does not argue.',
      ),
      h('div', { class: 'row' }, field('From', from), field('To', to)),
      h(
        'div',
        { class: 'row' },
        preset('Last 7 days', daysAgo(6)),
        preset('Last 30 days', daysAgo(29)),
        preset('Everything', earliest),
      ),
      h(
        'details',
        {},
        h('summary', {}, 'Your name and address on the report'),
        h(
          'p',
          { class: 'small muted' },
          'Optional. Stored on this device and printed at the top of the report.',
        ),
        field('Name', name),
        field('Address or unit', address),
      ),
      h('h2', {}, 'Export'),
      h(
        'div',
        { class: 'row' },
        h(
          'button',
          {
            type: 'button',
            class: 'primary',
            id: 'print',
            onclick: () => {
              window.print();
            },
          },
          'Print or save as PDF',
        ),
        h(
          'button',
          {
            type: 'button',
            id: 'export-html',
            onclick: () => {
              download(
                `noise-log-report-${stamp()}.html`,
                standaloneReport(build(), reportCss),
                'text/html',
              );
            },
          },
          'Download as HTML',
        ),
        h(
          'button',
          {
            type: 'button',
            id: 'export-csv',
            onclick: () => {
              const rows = build().rows.map((r) => r.incident);
              download(
                `noise-log-${stamp()}.csv`,
                '\uFEFF' + incidentsCsv(rows, baselines, calibration, jurisdiction),
                'text/csv',
              );
            },
          },
          'Download as CSV',
        ),
        h(
          'button',
          {
            type: 'button',
            id: 'copy-facts',
            onclick: () => {
              const text = factLines(build()).join('\n');
              void navigator.clipboard.writeText(text).then(
                () => {
                  status.replaceChildren(
                    h('p', {}, 'Summary copied. Paste it into your letter or email.'),
                  );
                },
                () => {
                  status.replaceChildren(
                    h('p', {}, 'Copying was refused. The summary is:'),
                    h('pre', { class: 'small' }, text),
                  );
                },
              );
            },
          },
          'Copy a plain-text summary',
        ),
      ),
      h('h2', {}, 'Backup'),
      h(
        'p',
        { class: 'small muted' },
        'One ZIP with the whole log, a CSV and any clips. It is the only copy outside this phone, and the way to move the log to another device.',
      ),
      h(
        'div',
        { class: 'row' },
        h(
          'button',
          { type: 'button', id: 'backup', onclick: () => void backup() },
          'Download a backup',
        ),
        h(
          'button',
          {
            type: 'button',
            id: 'import',
            onclick: () => {
              picker.click();
            },
          },
          'Import a backup',
        ),
        picker,
      ),
      status,
      __CROWD_ON__
        ? h(
            'p',
            { class: 'small' },
            h('a', { href: '#/share' }, 'Share entries to the neighbourhood map'),
            '. Optional, and nothing is sent unless you choose it. ',
            h('a', { href: '#/map' }, 'See the shared map'),
            '.',
          )
        : h(
            'p',
            { class: 'small' },
            h('a', { href: '#/share' }, 'See what a record would contain if it were ever shared'),
            '. Nothing is. ',
            h('a', { href: '#/map' }, 'A demo of a shared map, with invented figures'),
            '.',
          ),
      h('h2', {}, 'Preview'),
    ),
    frame,
  );
  render();
  return undefined;
}
