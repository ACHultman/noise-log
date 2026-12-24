import { VANCOUVER_LOCAL_AREAS } from '../../core/contribution.ts';
import {
  HOWS,
  parseCellsDocument,
  type AreaCell,
  type CellsDocument,
  type Share,
} from '../../core/crowd/aggregate.ts';
import {
  DAY_PARTS,
  DAY_PART_LABEL,
  DAY_TYPES,
  DAY_TYPE_LABEL,
  LENGTHS,
  LENGTH_LABEL,
  type AreaName,
} from '../../core/crowd/record.ts';
import { CATEGORIES, CATEGORY_LABEL } from '../../core/model.ts';
import { AREAS_GEO } from '../crowd/areas-geo.ts';
import { CROWD_ORIGIN, PROPOSAL_URL } from '../crowd/config.ts';
import { h, svg } from '../dom.ts';
import type { Cleanup } from '../main.ts';
import { errorCard, field } from '../ui.ts';

// Set when the app is built (vite.config.ts). The released build has the literal `false` here,
// so the bundler drops the other branch and the code it would have loaded.
declare const __CROWD_ON__: boolean;

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const monthName = (month: string): string =>
  `${MONTHS[Number(month.slice(5, 7)) - 1] ?? ''} ${month.slice(0, 4)}`;

const HOW_LABEL = { measured: 'Logged with the microphone', 'from-memory': 'Typed in from memory' };
const WITHHELD = 'fewer than 5 contributors';

/** Four steps for the map. A share is rounded to 5 already, so the edges are exact. */
const STEPS = [
  { below: 20, label: 'Under 20%' },
  { below: 35, label: '20% to 30%' },
  { below: 50, label: '35% to 45%' },
  { below: 101, label: '50% or more' },
];
const stepOf = (share: number): number => STEPS.findIndex((s) => share < s.below);

const percent = (share: Share): string => (share === null ? WITHHELD : `${share}%`);

function mostCommon(cell: AreaCell): string {
  const shown = CATEGORIES.filter((c) => cell.category[c] !== null);
  if (shown.length === 0) return 'not shown';
  const top = Math.max(...shown.map((c) => cell.category[c] ?? 0));
  // Ties are listed together: with shares rounded to 5 points, a tie is not a ranking.
  return `${shown
    .filter((c) => cell.category[c] === top)
    .map((c) => CATEGORY_LABEL[c])
    .join(', ')} (${top}%)`;
}

function breakdown<T extends string>(
  caption: string,
  keys: readonly T[],
  labels: Record<T, string>,
  values: Record<T, Share>,
): HTMLElement {
  return h(
    'table',
    { class: 'plain' },
    h('caption', {}, caption),
    h(
      'tbody',
      {},
      ...keys.map((key) =>
        h(
          'tr',
          {},
          h('th', { scope: 'row' }, labels[key]),
          h('td', { class: values[key] === null ? 'muted' : null }, percent(values[key])),
        ),
      ),
    ),
  );
}

function areaCard(name: AreaName, cell: AreaCell | undefined, inPilot: boolean): HTMLElement {
  if (cell === undefined) {
    return h(
      'li',
      { class: 'card area' },
      h('h3', {}, name),
      h(
        'p',
        { class: 'muted' },
        inPilot
          ? 'Not enough contributors to show. This says nothing about how quiet or noisy it is.'
          : 'Not part of the pilot.',
      ),
    );
  }
  return h(
    'li',
    { class: 'card area' },
    h('h3', {}, name),
    h(
      'dl',
      { class: 'facts' },
      h('dt', {}, 'People who shared reports'),
      h('dd', {}, cell.contributors.replace('-', ' to ').replace('+', ' or more')),
      h('dt', {}, 'Reports a week from a typical contributor'),
      h('dd', {}, `about ${cell.perContributorWeek}`),
      h('dt', {}, 'Reports at night, 10 pm to 7 am'),
      h('dd', {}, percent(cell.dayPart.night)),
      h('dt', {}, 'Most common kind'),
      h('dd', {}, mostCommon(cell)),
    ),
    h(
      'details',
      {},
      h('summary', {}, `Every figure for ${name}`),
      breakdown('Part of the day', DAY_PARTS, DAY_PART_LABEL, cell.dayPart),
      breakdown('Day of the week', DAY_TYPES, DAY_TYPE_LABEL, cell.dayType),
      breakdown('Kind of noise', CATEGORIES, CATEGORY_LABEL, cell.category),
      breakdown('Length', LENGTHS, LENGTH_LABEL, cell.length),
      breakdown('How it was logged', HOWS, HOW_LABEL, cell.how),
      h(
        'p',
        { class: 'small muted' },
        'Each figure is the average of every contributor\u2019s own share, rounded to 5 points, so a column need not add up to 100. A figure is left out when fewer than 5 contributors are behind it, and then a second is left out so the first cannot be worked out.',
      ),
    ),
  );
}

function choropleth(
  areas: Partial<Record<AreaName, AreaCell>>,
  pilot: readonly AreaName[],
): HTMLElement {
  const [, , width, height] = AREAS_GEO.viewBox;
  const drawing = svg(
    'svg',
    {
      viewBox: `0 0 ${width} ${height}`,
      role: 'img',
      'aria-label':
        'Map of Vancouver\u2019s 22 local areas, shaded by the share of shared reports that were at night. Every figure on it is in the list above.',
      class: 'area-map',
    },
    svg(
      'defs',
      {},
      svg(
        'pattern',
        { id: 'withheld', width: 14, height: 14, patternUnits: 'userSpaceOnUse' },
        svg('path', { d: 'M0,14L14,0', class: 'hatch' }),
      ),
    ),
  );
  for (const shape of AREAS_GEO.areas) {
    const cell = areas[shape.name];
    const night = cell?.dayPart.night ?? null;
    const kind =
      cell === undefined
        ? pilot.includes(shape.name)
          ? 'few'
          : 'out'
        : night === null
          ? 'few'
          : `step-${stepOf(night)}`;
    const says =
      cell === undefined
        ? pilot.includes(shape.name)
          ? 'not enough contributors to show'
          : 'not part of the pilot'
        : night === null
          ? `night share not shown: ${WITHHELD}`
          : `${night}% of shared reports at night`;
    drawing.append(
      svg(
        'g',
        { class: `area-shape ${kind}` },
        svg('title', {}, `${shape.name}: ${says}`),
        svg('path', { d: shape.path }),
        ...(night === null || cell === undefined
          ? []
          : [
              svg(
                'text',
                {
                  x: shape.labelX,
                  y: shape.labelY + 9,
                  'text-anchor': 'middle',
                  'aria-hidden': 'true',
                },
                String(night),
              ),
            ]),
      ),
    );
  }
  return h(
    'figure',
    { class: 'map-figure' },
    drawing as unknown as HTMLElement,
    h(
      'figcaption',
      { class: 'small' },
      'Share of shared reports that were at night, percent. Not how loud an area is, and not how many complaints it has.',
      h(
        'ul',
        { class: 'legend' },
        ...STEPS.map((s, i) => h('li', {}, h('span', { class: `swatch step-${i}` }), s.label)),
        h('li', {}, h('span', { class: 'swatch few' }), 'Not enough contributors'),
        h('li', {}, h('span', { class: 'swatch out' }), 'Not part of the pilot'),
      ),
    ),
  );
}

async function load(): Promise<CellsDocument> {
  if (!__CROWD_ON__) {
    const { DEMO_CELLS } = await import('../crowd/demo-cells.ts');
    const demo = parseCellsDocument(DEMO_CELLS, VANCOUVER_LOCAL_AREAS);
    if (demo === null) throw new Error('The demo figures are damaged.');
    return demo;
  }
  const { createApi } = await import('../crowd/api.ts');
  try {
    return await createApi(CROWD_ORIGIN).cells();
  } catch {
    throw new Error(
      'The shared map could not be read just now. Nothing was sent from this device in trying.',
    );
  }
}

/**
 * The shared map: what contributors' records add up to, area by area. The list
 * is the map; the drawing under it repeats one of its figures.
 *
 * In the released build this shows invented figures and says so. No request
 * is made.
 */
export async function mapView(main: HTMLElement): Promise<Cleanup | undefined> {
  main.append(h('h1', {}, 'Shared map'));
  if (!__CROWD_ON__) {
    main.append(
      h(
        'div',
        { class: 'card notice', id: 'demo-banner', role: 'note' },
        h('p', {}, h('strong', {}, 'Demo data. Collection is not switched on.')),
        h(
          'p',
          { class: 'small' },
          'Every figure on this screen is invented, to show what a shared map could look like. This app collects nothing from anyone and has no server to send to. ',
          h(
            'a',
            { href: PROPOSAL_URL, rel: 'noopener noreferrer', target: '_blank' },
            'The proposal for a real one',
          ),
          '.',
        ),
      ),
    );
  }
  let document_: CellsDocument;
  try {
    document_ = await load();
  } catch (error) {
    main.append(errorCard(error));
    return undefined;
  }
  main.append(
    h(
      'div',
      { class: 'card notice' },
      h('p', {}, h('strong', {}, 'What this is')),
      h(
        'ul',
        { class: 'small' },
        h(
          'li',
          {},
          'Reports that people chose to share from their own noise logs. Nobody checked them.',
        ),
        h(
          'li',
          {},
          'People who log noise are people bothered by it. The figures describe their reports, not the neighbourhood.',
        ),
        h('li', {}, 'An area with nothing shown is not a quiet area.'),
        h('li', {}, 'There are no decibels here. Phones cannot be compared with each other.'),
        h(
          'li',
          {},
          'Areas are listed by name. This is not a ranking and should not be read as one.',
        ),
      ),
    ),
  );
  if (document_.months.length === 0) {
    main.append(
      h(
        'p',
        { class: 'card' },
        'Nothing has been published yet. A month is published a week after it ends, for areas where at least 20 people contributed.',
      ),
    );
    return undefined;
  }

  const select = h(
    'select',
    { id: 'map-month' },
    ...document_.months.map((m, i) =>
      h('option', { value: m.month, selected: i === 0 }, monthName(m.month)),
    ),
  );
  const out = h('div', { id: 'map-out' });
  const draw = (): void => {
    const month = document_.months.find((m) => m.month === select.value) ?? document_.months[0];
    if (month === undefined) return;
    const withFigures = VANCOUVER_LOCAL_AREAS.filter((a) => month.areas[a] !== undefined);
    const without = VANCOUVER_LOCAL_AREAS.filter((a) => month.areas[a] === undefined);
    out.replaceChildren(
      h('h2', {}, `By area, ${monthName(month.month)}`),
      h(
        'p',
        { class: 'small muted' },
        `${withFigures.length} of 22 areas have enough contributors to show.`,
      ),
      h(
        'ul',
        { class: 'area-list' },
        ...withFigures.map((a) => areaCard(a, month.areas[a], true)),
        ...without.map((a) => areaCard(a, undefined, document_.pilotAreas.includes(a))),
      ),
      h('h2', {}, 'As a map'),
      choropleth(month.areas, document_.pilotAreas),
    );
  };
  select.addEventListener('change', draw);
  main.append(field('Month', select), out);
  draw();
  main.append(
    h(
      'p',
      { class: 'small muted' },
      'Area boundaries: contains information licensed under the ',
      h(
        'a',
        {
          href: 'https://opendata.vancouver.ca/pages/licence/',
          rel: 'noopener noreferrer',
          target: '_blank',
        },
        'Open Government Licence \u2013 Vancouver',
      ),
      '. Not affiliated with the City of Vancouver.',
    ),
    h('p', {}, h('a', { href: '#/report' }, 'Back to Report')),
  );
  return undefined;
}
