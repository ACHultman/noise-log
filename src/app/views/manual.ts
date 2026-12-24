import { CATEGORIES, CATEGORY_LABEL, type Category, type Incident } from '../../core/model.ts';
import { isoDate, localParts } from '../../core/time.ts';
import { getSettings, putIncident, requestPersistence } from '../db.ts';
import { h } from '../dom.ts';
import type { Cleanup } from '../main.ts';
import { chips, deviceTimeZone, field, offsetMinutesAt, uuid } from '../ui.ts';

const pad = (n: number): string => String(n).padStart(2, '0');

export async function manualView(main: HTMLElement): Promise<Cleanup | undefined> {
  const settings = await getSettings();
  const now = new Date();
  const p = localParts(now.getTime(), offsetMinutesAt(now));
  const earlier = localParts(now.getTime() - 15 * 60_000, offsetMinutesAt(now));
  let category: Category = 'other';

  const date = h('input', { type: 'date', value: isoDate(p), max: isoDate(p), required: true });
  const start = h('input', {
    type: 'time',
    value: `${pad(earlier.hour)}:${pad(earlier.minute)}`,
    required: true,
  });
  const end = h('input', {
    type: 'time',
    value: `${pad(p.hour)}:${pad(p.minute)}`,
    required: true,
  });
  const estimated = h('input', { type: 'checkbox', checked: true });
  const error = h('p', { class: 'error', role: 'alert' });

  const form = h(
    'form',
    { novalidate: true },
    field('Date it started', date),
    h(
      'div',
      { class: 'row' },
      field('Started', start),
      field('Ended', end, 'If earlier than the start, it is taken as the next day.'),
    ),
    h('div', { class: 'chips' }, h('label', {}, estimated, 'These times are approximate')),
    chips({
      legend: 'What kind of sound',
      choices: CATEGORIES.map((c) => [c, CATEGORY_LABEL[c]] as const),
      selected: [category],
      onChange: ([c]) => {
        if (c !== undefined) category = c;
      },
    }),
    error,
    h(
      'div',
      { class: 'row' },
      h('button', { type: 'submit', class: 'primary' }, 'Save and add details'),
      h('a', { class: 'button', href: '#/entries' }, 'Cancel'),
    ),
  );

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const [y, m, d] = date.value.split('-').map(Number);
    const [sh, sm] = start.value.split(':').map(Number);
    const [eh, em] = end.value.split(':').map(Number);
    if ([y, m, d, sh, sm, eh, em].some((n) => n === undefined || Number.isNaN(n))) {
      error.textContent = 'Fill in the date and both times.';
      return;
    }
    // Built in the device's own zone, so a time typed as 06:00 means 06:00 here.
    const startAt = new Date(y as number, (m as number) - 1, d, sh, sm);
    let endAt = new Date(y as number, (m as number) - 1, d, eh, em);
    if (endAt.getTime() < startAt.getTime()) endAt = new Date(endAt.getTime() + 86_400_000);
    if (startAt.getTime() > Date.now() + 60_000) {
      error.textContent = 'That start time is in the future.';
      return;
    }
    const incident: Incident = {
      id: uuid(),
      kind: 'manual',
      startUtc: startAt.toISOString(),
      endUtc: endAt.toISOString(),
      timeZone: deviceTimeZone(),
      utcOffsetMinutes: offsetMinutesAt(startAt),
      durationSeconds: (endAt.getTime() - startAt.getTime()) / 1000,
      timesEstimated: estimated.checked,
      clockCheck: null,
      category,
      place: settings.lastPlace,
      windows: settings.lastWindows,
      sourceDescription: '',
      effects: [],
      loudness: null,
      note: '',
      level: null,
      capture: null,
      wallSeconds: null,
      clip: null,
      createdUtc: new Date().toISOString(),
      editedUtc: null,
    };
    void putIncident(incident)
      .then(() => {
        void requestPersistence();
        location.hash = `#/entry/${incident.id}`;
      })
      .catch((e: unknown) => {
        error.textContent = e instanceof Error ? e.message : String(e);
      });
  });

  main.append(
    h('h1', {}, 'Add an entry from memory'),
    h(
      'p',
      { class: 'muted' },
      'For something that happened while you were not logging. It is marked as written afterwards, with the time you wrote it.',
    ),
    form,
  );
  return undefined;
}
