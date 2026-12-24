import {
  OMITTED,
  VANCOUVER_LOCAL_AREAS,
  contributionSet,
  parseArea,
} from '../../core/contribution.ts';
import { CATEGORY_LABEL } from '../../core/model.ts';
import {
  getCalibration,
  getSettings,
  listBaselines,
  listIncidents,
  updateSettings,
} from '../db.ts';
import { download, h } from '../dom.ts';
import type { Cleanup } from '../main.ts';
import { field, signed } from '../ui.ts';

const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/**
 * A preview of the contribution format. There is no upload here and no code
 * path to one: the only thing this screen can do with the records is show
 * them and save them to a file on this device.
 */
export async function shareView(main: HTMLElement): Promise<Cleanup | undefined> {
  const [incidents, baselines, calibration, settings] = await Promise.all([
    listIncidents(),
    listBaselines(),
    getCalibration(),
    getSettings(),
  ]);
  let area = parseArea(settings.area);
  const select = h(
    'select',
    { id: 'area' },
    h('option', { value: '' }, 'Leave it out'),
    ...VANCOUVER_LOCAL_AREAS.map((name) =>
      h('option', { value: name, selected: settings.area === name }, name),
    ),
  );
  const out = h('div', { id: 'share-preview' });

  const draw = (): void => {
    const set = contributionSet(incidents, baselines, calibration, area);
    const json = JSON.stringify(set, null, 2);
    out.replaceChildren(
      h('h2', {}, `${set.records.length} ${set.records.length === 1 ? 'record' : 'records'}`),
      set.records.length === 0
        ? h('p', { class: 'muted' }, 'Nothing logged yet, so there is nothing to show.')
        : h(
            'div',
            {
              class: 'report-frame',
              tabindex: 0,
              role: 'region',
              'aria-label': 'Records as a table',
            },
            h(
              'table',
              { class: 'plain share-table' },
              h(
                'thead',
                {},
                h(
                  'tr',
                  {},
                  ...[
                    'Date',
                    'Hour',
                    'Area',
                    'Kind',
                    'Length',
                    'Average',
                    'Maximum',
                    'C\u2212A',
                    'Device',
                    'Processing',
                  ].map((c) => h('th', { scope: 'col' }, c)),
                ),
              ),
              h(
                'tbody',
                {},
                ...set.records.map((r) =>
                  h(
                    'tr',
                    {},
                    h('td', {}, `${WEEKDAY[r.weekday] ?? ''} ${r.date}`),
                    h('td', {}, `${String(r.hour).padStart(2, '0')}:00`),
                    h('td', {}, r.area?.id ?? 'not given'),
                    h('td', {}, CATEGORY_LABEL[r.category]),
                    h('td', {}, r.duration.replace(/-/g, ' ')),
                    h('td', {}, r.aboveDb === null ? 'not measured' : `${signed(r.aboveDb)} dB`),
                    h('td', {}, r.maxAboveDb === null ? '' : `${signed(r.maxAboveDb)} dB`),
                    h('td', {}, r.cMinusA === null ? '' : `${r.cMinusA} dB`),
                    h('td', {}, r.deviceClass ?? ''),
                    h('td', {}, r.processing ?? ''),
                  ),
                ),
              ),
            ),
          ),
      h(
        'div',
        { class: 'row' },
        h(
          'button',
          {
            type: 'button',
            id: 'download-contribution',
            onclick: () => {
              download('noise-log-contribution-records.json', json, 'application/json');
            },
          },
          'Save these records to a file',
        ),
      ),
      h(
        'details',
        {},
        h('summary', {}, 'The exact file'),
        h('pre', { class: 'small code', tabindex: 0 }, json),
      ),
    );
  };

  select.addEventListener('change', () => {
    area = parseArea(select.value);
    void updateSettings({ area: select.value });
    draw();
  });

  main.append(
    h('h1', {}, 'What a shared record would contain'),
    h(
      'div',
      { class: 'card notice ok' },
      h('p', {}, h('strong', {}, 'Nothing is shared. ')),
      h(
        'p',
        { class: 'small' },
        'This app does not upload anything and has no server to upload to. This screen shows a proposed format: what an entry would be cut down to if a shared neighbourhood map ever existed and you chose to add to it. It is here so the format can be looked at.',
      ),
    ),
    h('h2', {}, 'Left out of every record'),
    h('ul', { class: 'small' }, ...OMITTED.map((o) => h('li', {}, o))),
    field(
      'Area',
      select,
      'One of the City of Vancouver\u2019s 22 local areas, or nothing. Never an address.',
    ),
    out,
    h(
      'p',
      { class: 'small' },
      h(
        'a',
        {
          href: 'https://github.com/ACHultman/noise-log/blob/main/docs/crowd-map.md',
          rel: 'noopener noreferrer',
          target: '_blank',
        },
        'What a shared map would need before it could be trusted',
      ),
    ),
    h('p', {}, h('a', { href: '#/report' }, 'Back to Report')),
  );
  draw();
  return undefined;
}
