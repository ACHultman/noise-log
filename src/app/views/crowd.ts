import { VANCOUVER_LOCAL_AREAS, OMITTED } from '../../core/contribution.ts';
import {
  CROWD_OMITTED,
  DAY_PART_LABEL,
  DAY_TYPE_LABEL,
  LENGTH_LABEL,
  RETENTION_DAYS,
  type AreaName,
  type CrowdRecord,
} from '../../core/crowd/record.ts';
import { CATEGORY_LABEL } from '../../core/model.ts';
import { hhmm, isoDate, localParts } from '../../core/time.ts';
import { ApiError, createApi, type Status } from '../crowd/api.ts';
import { CROWD_CONTACT, CROWD_ORIGIN, POLICY_URL } from '../crowd/config.ts';
import {
  CONSENT,
  CONSENT_AGE,
  CONSENT_BUTTON,
  CONSENT_TITLE,
  CONSENT_VERSION,
} from '../crowd/consent.ts';
import {
  candidates,
  deletionsFor,
  expired,
  newState,
  plan,
  readState,
  type Candidate,
  type CrowdState,
  type SharedRecord,
} from '../crowd/share.ts';
import {
  getCalibration,
  getCrowdState,
  getSettings,
  listBaselines,
  listIncidents,
  setCrowdState,
  updateSettings,
} from '../db.ts';
import { announce, h } from '../dom.ts';
import type { Cleanup } from '../main.ts';
import { confirmDialog, errorCard, field } from '../ui.ts';

/**
 * The sharing screen. It exists only in a build made with a backend, which the
 * released build is not.
 *
 * Order matters here. Until the person has agreed, this screen makes no
 * request of any kind: the backend does not learn that the screen was opened.
 */

const REFUSALS: Record<string, string> = {
  network: 'Could not reach the shared map. Nothing was sent. Try again when you are online.',
  'not-accepting': 'The shared map is not accepting records at the moment. Nothing was sent.',
  'area-not-open': 'That area is not part of the pilot. Nothing was sent.',
  'month-closed': 'That month has closed and can no longer be added to. Nothing was sent.',
  'pseudonym-bound':
    'This month\u2019s records from this device were sent for another area, and a device can share for one area a month. Nothing was sent.',
  'network-limit':
    'Too many new contributors have joined from your network lately. Nothing was sent. Try again tomorrow, or from another connection.',
  'closed-today':
    'The shared map has taken all the new contributors it accepts in a day. Nothing was sent. Try again tomorrow.',
  'day-limit': 'This device has sent all it can today. Nothing was sent. Try again tomorrow.',
  'month-limit': 'This device has sent all it can for that month. Nothing was sent.',
};
const explain = (error: unknown): string =>
  error instanceof ApiError
    ? (REFUSALS[error.code] ??
      'The shared map refused the request. Nothing was changed on this device.')
    : error instanceof Error
      ? error.message
      : String(error);

const UNAVAILABLE: Record<NonNullable<Candidate['unavailable']>, string> = {
  'already-sent': 'already shared',
  'month-closed': 'its month has closed',
  'other-area': 'this month was shared for another area',
  'month-full': 'the month\u2019s limit is reached',
};

function when(incident: { startUtc: string; utcOffsetMinutes: number }): string {
  const p = localParts(Date.parse(incident.startUtc), incident.utcOffsetMinutes);
  return `${isoDate(p)} ${hhmm(p)}`;
}

const cells = (r: Omit<CrowdRecord, 'rid'>): HTMLElement[] => [
  h('td', {}, DAY_TYPE_LABEL[r.dayType]),
  h('td', {}, DAY_PART_LABEL[r.dayPart]),
  h('td', {}, CATEGORY_LABEL[r.category]),
  h('td', {}, LENGTH_LABEL[r.length]),
  h('td', {}, r.measured ? 'Measured' : 'From memory'),
];
const HEAD = ['Weekday or weekend', 'Part of the day', 'Kind', 'Length', 'How'];

function consentScreen(main: HTMLElement, onAgree: () => void): void {
  const age = h('input', { type: 'checkbox', id: 'consent-age' });
  const agree = h(
    'button',
    {
      type: 'button',
      class: 'primary',
      id: 'consent-agree',
      disabled: true,
      onclick: () => {
        if (age.checked) onAgree();
      },
    },
    CONSENT_BUTTON,
  );
  age.addEventListener('change', () => {
    agree.disabled = !age.checked;
  });
  main.append(
    h('h1', {}, CONSENT_TITLE),
    h(
      'div',
      { class: 'card notice ok' },
      h('p', {}, h('strong', {}, 'Nothing has been sent, and opening this screen sent nothing.')),
    ),
    ...CONSENT.map((c) => h('section', {}, h('h2', {}, c.heading), h('p', {}, c.body))),
    h(
      'p',
      {},
      'Questions, or a request about your data: ',
      h('a', { href: `mailto:${CROWD_CONTACT}` }, CROWD_CONTACT),
      '. ',
      h(
        'a',
        { href: POLICY_URL, rel: 'noopener noreferrer', target: '_blank' },
        'The privacy policy',
      ),
      '.',
    ),
    h('label', { class: 'check' }, age, ' ', CONSENT_AGE),
    h('div', { class: 'row' }, agree, h('a', { class: 'button', href: '#/report' }, 'No thanks')),
  );
}

export async function crowdView(main: HTMLElement): Promise<Cleanup | undefined> {
  const stored = readState(await getCrowdState<unknown>());
  if (stored?.consent !== CONSENT_VERSION) {
    consentScreen(main, () => {
      // Agreeing again after the words changed keeps the secret, so earlier records stay deletable.
      const next: CrowdState =
        stored === null ? newState(CONSENT_VERSION) : { ...stored, consent: CONSENT_VERSION };
      void setCrowdState(next).then(() => {
        announce('Agreed. Nothing has been sent yet.');
        main.replaceChildren();
        void crowdView(main).then(() => {
          main.focus({ preventScroll: true });
        });
      });
    });
    return undefined;
  }
  let state: CrowdState = stored;
  const api = createApi(CROWD_ORIGIN);
  const [incidents, baselines, calibration, settings] = await Promise.all([
    listIncidents(),
    listBaselines(),
    getCalibration(),
    getSettings(),
  ]);

  main.append(h('h1', {}, 'Share entries to the map'));
  const message = h('div', { id: 'crowd-message', role: 'status' });
  const chooser = h('div', { id: 'crowd-chooser' });
  const sharedOut = h('div', { id: 'crowd-shared' });
  main.append(message, chooser, sharedOut);
  const say = (text: string, bad = false): void => {
    message.replaceChildren(
      h('div', { class: `card notice ${bad ? 'bad' : 'ok'}` }, h('p', {}, text)),
    );
    announce(text);
  };

  let status: Status | null = null;
  try {
    status = await api.status();
  } catch (error) {
    chooser.append(errorCard(new Error(explain(error))));
  }

  const drawShared = (): void => {
    const now = new Date();
    const rows = [...state.shared].sort(
      (a, b) => b.month.localeCompare(a.month) || a.rid.localeCompare(b.rid),
    );
    sharedOut.replaceChildren(
      h('h2', {}, 'What I have shared'),
      rows.length === 0
        ? h('p', { class: 'muted' }, 'Nothing so far.')
        : h(
            'div',
            {
              class: 'scroll-x',
              tabindex: 0,
              role: 'region',
              'aria-label': 'Records shared from this device',
            },
            h(
              'table',
              { class: 'plain nowrap', id: 'shared-table' },
              h(
                'thead',
                {},
                h(
                  'tr',
                  {},
                  ...['Month', 'Area', ...HEAD, ''].map((c) =>
                    c === '' ? h('td', {}) : h('th', { scope: 'col' }, c),
                  ),
                ),
              ),
              h(
                'tbody',
                {},
                ...rows.map((s) =>
                  h(
                    'tr',
                    {},
                    h('td', {}, s.month),
                    h('td', {}, s.area),
                    ...cells(s.record),
                    h(
                      'td',
                      {},
                      expired(s.month, now)
                        ? h('span', { class: 'muted' }, 'Deleted by now')
                        : h(
                            'button',
                            {
                              type: 'button',
                              class: 'danger',
                              'aria-label': `Delete the shared record: ${s.month}, ${CATEGORY_LABEL[s.record.category]}, ${DAY_PART_LABEL[s.record.dayPart]}`,
                              onclick: () => void removeOne(s),
                            },
                            'Delete',
                          ),
                    ),
                  ),
                ),
              ),
            ),
          ),
      h(
        'p',
        { class: 'small muted' },
        `This list is kept on this device. Records are deleted from the shared map automatically ${RETENTION_DAYS} days after their month ends.`,
      ),
      h(
        'div',
        { class: 'row' },
        h(
          'button',
          { type: 'button', class: 'danger', id: 'crowd-leave', onclick: () => void leave() },
          'Delete everything I shared, and stop',
        ),
      ),
    );
  };

  const removeOne = async (record: SharedRecord): Promise<void> => {
    try {
      for (const deletion of await deletionsFor(state, new Date(), [record]))
        await api.remove(deletion);
    } catch (error) {
      say(`Not deleted. ${explain(error)}`, true);
      return;
    }
    state = { ...state, shared: state.shared.filter((s) => s.rid !== record.rid) };
    await setCrowdState(state);
    say('Deleted from the shared map.');
    drawShared();
    drawChooser();
  };

  const leave = async (): Promise<void> => {
    const yes = await confirmDialog(
      'Delete everything you shared?',
      'Every record this device sent is deleted from the shared map, and this device forgets the code that linked them to it. Published totals are worked out again without them within a day, except for months whose records had already been deleted. Your own log on this device is not touched.',
      'Delete and stop',
    );
    if (!yes) return;
    try {
      for (const deletion of await deletionsFor(state, new Date())) await api.remove(deletion);
    } catch (error) {
      say(`Nothing was deleted. ${explain(error)}`, true);
      return;
    }
    await setCrowdState(null);
    announce('Everything you shared was deleted.');
    location.hash = '#/report';
  };

  let area: AreaName | null = null;
  const chosen = new Set<string>();

  const drawChooser = (): void => {
    if (status === null) return;
    const s = status;
    if (!s.accepting || s.pilotAreas.length === 0) {
      chooser.replaceChildren(
        h(
          'p',
          { class: 'card' },
          'The shared map is not accepting records at the moment. You can still delete what you shared.',
        ),
      );
      return;
    }
    if (area === null || !s.pilotAreas.includes(area)) {
      area = s.pilotAreas.find((a) => a === settings.area) ?? null;
    }
    const select = h(
      'select',
      { id: 'crowd-area' },
      h('option', { value: '' }, 'Choose an area'),
      ...s.pilotAreas.map((name) => h('option', { value: name, selected: area === name }, name)),
    );
    select.addEventListener('change', () => {
      area = s.pilotAreas.find((a) => a === select.value) ?? null;
      chosen.clear();
      if (area !== null) void updateSettings({ area });
      drawChooser();
    });
    const outside = VANCOUVER_LOCAL_AREAS.length - s.pilotAreas.length;
    const head = [
      h('h2', {}, 'Choose entries'),
      field(
        'Your local area',
        select,
        outside > 0
          ? `The pilot covers ${s.pilotAreas.join(' and ')}. If you live elsewhere, there is nothing to share yet.`
          : 'Never an address.',
      ),
    ];
    if (area === null) {
      chooser.replaceChildren(...head);
      return;
    }
    const where = area;
    const list = candidates(incidents, baselines, calibration, state, where, s.openMonths);
    const available = list.filter((c) => c.unavailable === null);
    for (const id of [...chosen])
      if (!available.some((c) => c.incident.id === id)) chosen.delete(id);
    const picked = (): Candidate[] => available.filter((c) => chosen.has(c.incident.id));
    const preview = h('div', { id: 'crowd-preview' });

    const drawPreview = (): void => {
      const now = picked();
      if (now.length === 0) {
        preview.replaceChildren(
          h('p', { class: 'muted' }, 'Nothing is ticked, so nothing would be sent.'),
        );
        return;
      }
      void plan(state, where, now).then((planned) => {
        const total = planned.reduce((n, p) => n + p.submission.records.length, 0);
        preview.replaceChildren(
          h('h2', {}, `Exactly what would be sent: ${total} ${total === 1 ? 'record' : 'records'}`),
          h(
            'div',
            { class: 'report-frame', tabindex: 0, role: 'region', 'aria-label': 'Records to send' },
            h(
              'table',
              { class: 'plain share-table', id: 'preview-table' },
              h(
                'thead',
                {},
                h('tr', {}, ...['Month', 'Area', ...HEAD].map((c) => h('th', { scope: 'col' }, c))),
              ),
              h(
                'tbody',
                {},
                ...planned.flatMap((p) =>
                  p.remember.map((r) =>
                    h('tr', {}, h('td', {}, r.month), h('td', {}, r.area), ...cells(r.record)),
                  ),
                ),
              ),
            ),
          ),
          h(
            'details',
            {},
            h('summary', {}, 'The exact bytes'),
            h(
              'p',
              { class: 'small' },
              'Each block is one request. "pseudonym" and "rid" are random codes made on this device; the server keeps only a scrambled form of them.',
            ),
            ...planned.map((p) =>
              h('pre', { class: 'small code', tabindex: 0 }, JSON.stringify(p.submission, null, 2)),
            ),
          ),
          h(
            'div',
            { class: 'row' },
            h(
              'button',
              {
                type: 'button',
                class: 'primary',
                id: 'crowd-send',
                onclick: () => void send(planned),
              },
              `Send ${total} ${total === 1 ? 'record' : 'records'}`,
            ),
          ),
        );
      });
    };

    const send = async (planned: Awaited<ReturnType<typeof plan>>): Promise<void> => {
      let accepted = 0;
      try {
        for (const p of planned) {
          await api.submit(p.submission);
          // Remembered request by request, so a failure part-way leaves an accurate list.
          state = { ...state, shared: [...state.shared, ...p.remember] };
          await setCrowdState(state);
          accepted += p.remember.length;
        }
      } catch (error) {
        say(
          accepted === 0
            ? explain(error)
            : `${accepted} sent, then: ${explain(error)} The rest were not sent.`,
          true,
        );
        chosen.clear();
        drawShared();
        drawChooser();
        return;
      }
      chosen.clear();
      say(
        `${accepted} ${accepted === 1 ? 'record' : 'records'} sent. They count towards the month\u2019s totals, which are published a week after the month ends.`,
      );
      drawShared();
      drawChooser();
    };

    chooser.replaceChildren(
      ...head,
      available.length === 0
        ? h(
            'p',
            { class: 'muted' },
            list.length === 0
              ? 'Nothing logged yet, so there is nothing to share.'
              : 'No entry can be shared right now. Only entries from the current month can be, and from last month during its first week after.',
          )
        : h(
            'fieldset',
            { id: 'crowd-entries' },
            h('legend', {}, 'Entries that can be shared. None is ticked until you tick it.'),
            ...available.map((c) => {
              const box = h('input', {
                type: 'checkbox',
                value: c.incident.id,
                checked: chosen.has(c.incident.id),
              });
              box.addEventListener('change', () => {
                if (box.checked) chosen.add(c.incident.id);
                else chosen.delete(c.incident.id);
                drawPreview();
              });
              return h(
                'label',
                { class: 'check' },
                box,
                ' ',
                `${when(c.incident)}, ${CATEGORY_LABEL[c.incident.category]}`,
              );
            }),
          ),
      ...(list.some((c) => c.unavailable !== null)
        ? [
            h(
              'details',
              {},
              h(
                'summary',
                {},
                `${list.length - available.length} entries that cannot be shared now`,
              ),
              h(
                'ul',
                { class: 'small' },
                ...list
                  .filter((c) => c.unavailable !== null)
                  .map((c) =>
                    h(
                      'li',
                      {},
                      `${when(c.incident)}: ${UNAVAILABLE[c.unavailable ?? 'already-sent']}`,
                    ),
                  ),
              ),
            ),
          ]
        : []),
      preview,
      h(
        'details',
        {},
        h('summary', {}, 'Left out of every record'),
        h('ul', { class: 'small' }, ...[...OMITTED, ...CROWD_OMITTED].map((o) => h('li', {}, o))),
      ),
    );
    drawPreview();
  };

  drawChooser();
  drawShared();
  main.append(
    h(
      'p',
      { class: 'small' },
      h('a', { href: '#/map' }, 'See the shared map'),
      ' \u00b7 ',
      h('a', { href: POLICY_URL, rel: 'noopener noreferrer', target: '_blank' }, 'Privacy policy'),
      ' \u00b7 ',
      h('a', { href: `mailto:${CROWD_CONTACT}` }, CROWD_CONTACT),
    ),
    h('p', {}, h('a', { href: '#/report' }, 'Back to Report')),
  );
  return undefined;
}

/**
 * Used by Setup's "Delete everything": withdraw what was shared before the
 * device forgets the code that could. Returns a message if it could not.
 */
export async function withdrawEverything(): Promise<string | null> {
  const state = readState(await getCrowdState<unknown>());
  if (state === null || state.shared.length === 0) return null;
  try {
    const api = createApi(CROWD_ORIGIN);
    for (const deletion of await deletionsFor(state, new Date())) await api.remove(deletion);
    return null;
  } catch (error) {
    return explain(error);
  }
}
