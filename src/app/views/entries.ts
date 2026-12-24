import { CATEGORY_LABEL, type Incident } from '../../core/model.ts';
import { describeLevel } from '../../core/relative.ts';
import { duration, hhmm, isoDate, localParts, longDate } from '../../core/time.ts';
import { getCalibration, listBaselines, listIncidents } from '../db.ts';
import { h } from '../dom.ts';
import type { Cleanup } from '../main.ts';

export async function entriesView(main: HTMLElement): Promise<Cleanup | undefined> {
  const [incidents, baselines, calibration] = await Promise.all([
    listIncidents(),
    listBaselines(),
    getCalibration(),
  ]);
  main.append(
    h('h1', {}, 'Entries'),
    h(
      'div',
      { class: 'row' },
      h('a', { class: 'button', href: '#/new' }, 'Add an entry from memory'),
    ),
  );
  if (incidents.length === 0) {
    main.append(
      h('p', { class: 'muted' }, 'Nothing logged yet. Entries appear here, newest first.'),
    );
    return undefined;
  }
  const byDay = new Map<string, { label: string; items: Incident[] }>();
  for (const incident of incidents) {
    const p = localParts(Date.parse(incident.startUtc), incident.utcOffsetMinutes);
    const key = isoDate(p);
    const group = byDay.get(key) ?? { label: longDate(p), items: [] };
    group.items.push(incident);
    byDay.set(key, group);
  }
  for (const { label, items } of byDay.values()) {
    main.append(h('h2', { class: 'day-heading' }, label));
    const list = h('ul', { class: 'entry-list' });
    for (const incident of items) {
      const start = localParts(Date.parse(incident.startUtc), incident.utcOffsetMinutes);
      const end = localParts(Date.parse(incident.endUtc), incident.utcOffsetMinutes);
      const level = describeLevel(incident, baselines, calibration);
      list.append(
        h(
          'li',
          {},
          h(
            'a',
            { href: `#/entry/${incident.id}` },
            h('span', { class: 'when' }, `${hhmm(start)} to ${hhmm(end)}`),
            ` \u00b7 ${duration(incident.durationSeconds)} \u00b7 ${CATEGORY_LABEL[incident.category]}`,
            h(
              'span',
              { class: 'muted small' },
              h('br', {}),
              incident.kind === 'manual' ? 'From memory' : (level?.headline ?? 'Measured'),
              incident.clip === null ? '' : ' \u00b7 clip kept',
            ),
          ),
        ),
      );
    }
    main.append(list);
  }
  return undefined;
}
