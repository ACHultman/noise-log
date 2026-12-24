import {
  CATEGORIES,
  CATEGORY_LABEL,
  EFFECTS,
  EFFECT_LABEL,
  type Incident,
  WINDOWS,
} from '../../core/model.ts';
import { describeLevel, processing } from '../../core/relative.ts';
import {
  duration,
  hhmm,
  hhmmss,
  isoDate,
  localParts,
  longDate,
  offsetLabel,
} from '../../core/time.ts';
import {
  deleteClip,
  deleteIncident,
  getCalibration,
  getClip,
  getIncident,
  listBaselines,
  listIncidents,
  putIncident,
  updateSettings,
} from '../db.ts';
import { announce, h } from '../dom.ts';
import type { Cleanup } from '../main.ts';
import { bandPlot, tracePlot } from '../plots.ts';
import { bytes, chips, confirmDialog, errorCard, field, signed } from '../ui.ts';

const WINDOW_LABEL = { closed: 'Closed', open: 'Open', unknown: 'Not sure' } as const;

export async function entryView(main: HTMLElement, id: string): Promise<Cleanup | undefined> {
  const [found, baselines, calibration, all] = await Promise.all([
    getIncident(id),
    listBaselines(),
    getCalibration(),
    listIncidents(),
  ]);
  if (found === null) {
    main.append(
      h('h1', {}, 'Entry not found'),
      h('p', {}, 'It may have been deleted. ', h('a', { href: '#/entries' }, 'Back to entries')),
    );
    return undefined;
  }
  let incident: Incident = found;
  let clipUrl: string | null = null;
  const saved = h('p', { class: 'muted small', role: 'status' });

  const save = async (patch: Partial<Incident>): Promise<void> => {
    incident = { ...incident, ...patch, editedUtc: new Date().toISOString() };
    try {
      await putIncident(incident);
      saved.textContent = 'Saved.';
      if (patch.place !== undefined || patch.windows !== undefined) {
        await updateSettings({ lastPlace: incident.place, lastWindows: incident.windows });
      }
    } catch (error) {
      saved.replaceChildren(errorCard(error));
    }
  };

  const start = localParts(Date.parse(incident.startUtc), incident.utcOffsetMinutes);
  const end = localParts(Date.parse(incident.endUtc), incident.utcOffsetMinutes);
  const created = localParts(Date.parse(incident.createdUtc), incident.utcOffsetMinutes);

  main.append(
    h('h1', {}, `${longDate(start)}, ${hhmm(start)}`),
    h(
      'table',
      { class: 'plain' },
      h(
        'tbody',
        {},
        h(
          'tr',
          {},
          h('th', { scope: 'row' }, 'Started'),
          h(
            'td',
            {},
            `${isoDate(start)} ${hhmmss(start)} (${offsetLabel(incident.utcOffsetMinutes)}, ${incident.timeZone})`,
          ),
        ),
        h(
          'tr',
          {},
          h('th', { scope: 'row' }, 'Ended'),
          h('td', {}, `${isoDate(end)} ${hhmmss(end)}`),
        ),
        h(
          'tr',
          {},
          h('th', { scope: 'row' }, 'Length'),
          h('td', {}, duration(incident.durationSeconds)),
        ),
        h(
          'tr',
          {},
          h('th', { scope: 'row' }, 'How'),
          h(
            'td',
            {},
            incident.kind === 'measured'
              ? 'Logged while it was happening, microphone on.'
              : `Written from memory on ${isoDate(created)} at ${hhmm(created)}.${incident.timesEstimated ? ' Times are approximate.' : ''}`,
          ),
        ),
        h(
          'tr',
          {},
          h('th', { scope: 'row' }, 'Clock'),
          h(
            'td',
            {},
            incident.clockCheck === null
              ? "The phone's clock, not checked against anything."
              : `The phone's clock. It differed from this site's server by ${Math.max(1, Math.round(Math.abs(incident.clockCheck.skewMs) / 1000))} s or less when checked.`,
          ),
        ),
      ),
    ),
  );

  // ---- level ----
  const level = describeLevel(incident, baselines, calibration);
  if (level !== null && incident.level !== null && incident.capture !== null) {
    const l = incident.level;
    const reference =
      level.basis === 'baseline' && level.baseline !== null
        ? level.baseline.baseline.level.leqA
        : (l.l90 ?? l.leqA);
    const referenceLabel =
      level.basis === 'baseline'
        ? "the room's quiet baseline"
        : 'the quietest tenth of this recording';
    const card = h(
      'div',
      { class: 'card', id: 'level' },
      h('h2', {}, 'Level'),
      h('p', {}, h('strong', {}, `${level.headline}.`)),
    );
    const rows: [string, string][] = [];
    if (level.aboveDb !== null) rows.push(['Average (LAeq)', `${signed(level.aboveDb)} dB`]);
    if (level.maxAboveDb !== null)
      rows.push(['Loudest moment (LAFmax)', `${signed(level.maxAboveDb)} dB`]);
    if (l.l10 !== null && l.l90 !== null)
      rows.push(['Spread, L10 minus L90', `${Math.round(l.l10 - l.l90)} dB`]);
    rows.push([
      'Bass indicator, C minus A',
      `${level.cMinusA} dB${level.lowFrequency ? ' (low-frequency)' : ''}`,
    ]);
    if (level.absolute !== null) {
      rows.push([
        'Estimate from your calibration',
        `${level.absolute.dbA} dB(A) \u00b1 ${level.absolute.uncertaintyDb} dB`,
      ]);
    }
    card.append(
      h(
        'table',
        { class: 'plain' },
        h(
          'tbody',
          {},
          ...rows.map(([k, v]) => h('tr', {}, h('th', { scope: 'row' }, k), h('td', {}, v))),
        ),
      ),
      h(
        'p',
        { class: 'small muted' },
        `Figures are relative to ${referenceLabel}. They are not sound pressure levels.`,
      ),
    );
    if (level.lowFrequency) {
      card.append(
        h(
          'p',
          { class: 'small' },
          'A-weighting discounts bass, so for this entry the A-weighted figures understate what you heard. The C-weighted line and the low bands below show it better.',
        ),
      );
    }
    if (level.caveats.length > 0) {
      card.append(
        h('h3', {}, 'Reasons for caution'),
        h('ul', { class: 'small' }, ...level.caveats.map((c) => h('li', {}, c))),
      );
    }
    const trace = tracePlot(l, reference, referenceLabel);
    if (trace !== null)
      card.append(
        h('h3', {}, 'Over time'),
        trace,
        h(
          'p',
          { class: 'small muted' },
          'Solid: A-weighted. Dashed: C-weighted. One point per second.',
        ),
      );
    const baselineLevel =
      level.basis === 'baseline' && level.baseline !== null ? level.baseline.baseline.level : null;
    const bands = bandPlot(l, baselineLevel);
    if (bands !== null) {
      card.append(
        h('h3', {}, 'By octave band'),
        bands,
        h(
          'p',
          { class: 'small muted' },
          baselineLevel === null
            ? 'Decibels relative to digital full scale, by octave band in hertz. Phones are not built to be accurate below about 100 Hz, so treat the two lowest bars as indications.'
            : 'Decibels above the quiet baseline in each octave band, in hertz. Phones are not built to be accurate below about 100 Hz.',
        ),
      );
    }
    const p = processing(incident.capture);
    card.append(
      h(
        'details',
        {},
        h('summary', {}, 'Raw figures and capture details'),
        h(
          'table',
          { class: 'plain' },
          h(
            'tbody',
            {},
            ...(
              [
                ['LAeq', `${l.leqA} dBFS`],
                ['LCeq', `${l.leqC} dBFS`],
                ['LZeq', `${l.leqZ} dBFS`],
                ['LAFmax', `${l.lafMax} dBFS`],
                [
                  'L10 / L50 / L90',
                  l.l10 === null ? 'too short' : `${l.l10} / ${l.l50} / ${l.l90} dBFS`,
                ],
                ['Peak sample', `${l.peak} dBFS`],
                ['Samples at full scale', String(l.clippedSamples)],
                ['Metered', `${l.seconds} s of ${incident.wallSeconds ?? '?'} s`],
                ['Sample rate', `${l.sampleRate} Hz`],
                ['Automatic gain control', p.autoGainControl],
                ['Noise suppression', p.noiseSuppression],
                ['Echo cancellation', p.echoCancellation],
                ['Browser', incident.capture.browser],
                ['Microphone', incident.capture.deviceLabel || 'not named'],
              ] as [string, string][]
            ).map(([k, v]) => h('tr', {}, h('th', { scope: 'row' }, k), h('td', {}, v))),
          ),
        ),
        h(
          'p',
          { class: 'small muted' },
          'dBFS is decibels relative to the largest signal the phone can represent. It is a property of the recording, not of the room.',
        ),
      ),
    );
    main.append(card);
  }

  // ---- clip ----
  if (incident.clip !== null) {
    const clipCard = h('div', { class: 'card', id: 'clip-card' }, h('h2', {}, 'Audio clip'));
    const stored = await getClip(incident.clip.id);
    if (stored === null) {
      clipCard.append(
        h('p', { class: 'error' }, 'The clip is listed but its audio is missing from storage.'),
      );
    } else {
      clipUrl = URL.createObjectURL(new Blob([stored.data], { type: stored.mime }));
      clipCard.append(h('audio', { controls: true, preload: 'metadata', src: clipUrl }));
    }
    clipCard.append(
      h(
        'p',
        { class: 'small muted' },
        `${duration(incident.clip.seconds)}, ${bytes(incident.clip.bytes)}, ${incident.clip.mime}. Stored only on this device.`,
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'danger',
          onclick: () => {
            void confirmDialog(
              'Delete this clip?',
              'The audio is removed for good. The entry and its level figures stay.',
              'Delete clip',
            ).then(async (yes) => {
              if (!yes) return;
              incident = await deleteClip(incident);
              // Take the player down before its address is withdrawn, or the browser logs a failed load.
              const player = clipCard.querySelector('audio');
              if (player !== null) {
                player.pause();
                player.removeAttribute('src');
                player.load();
              }
              if (clipUrl !== null) URL.revokeObjectURL(clipUrl);
              clipUrl = null;
              clipCard.replaceChildren(h('h2', {}, 'Audio clip'), h('p', {}, 'Clip deleted.'));
              announce('Clip deleted.');
            });
          },
        },
        'Delete clip',
      ),
    );
    main.append(clipCard);
  }

  // ---- details ----
  const places = [...new Set(all.map((i) => i.place).filter((p) => p !== ''))].slice(0, 12);
  const placeList = h(
    'datalist',
    { id: 'places' },
    ...places.map((p) => h('option', { value: p })),
  );
  const place = h('input', {
    type: 'text',
    value: incident.place,
    maxlength: 80,
    list: 'places',
    autocomplete: 'off',
    placeholder: 'Bedroom',
  });
  place.addEventListener('change', () => void save({ place: place.value.trim() }));
  const source = h('input', {
    type: 'text',
    value: incident.sourceDescription,
    maxlength: 200,
    autocomplete: 'off',
  });
  source.addEventListener('change', () => void save({ sourceDescription: source.value.trim() }));
  const note = h('textarea', { maxlength: 2000, rows: 4 }, incident.note);
  note.addEventListener('change', () => void save({ note: note.value.trim() }));

  main.append(
    h('h2', {}, 'Details'),
    h(
      'p',
      { class: 'muted small' },
      'All optional. Changes save as you make them. Describe what you heard; leave out what you think of whoever made it.',
    ),
    chips({
      legend: 'What kind of sound',
      choices: CATEGORIES.map((c) => [c, CATEGORY_LABEL[c]] as const),
      selected: [incident.category],
      onChange: ([c]) => {
        if (c !== undefined) void save({ category: c });
      },
    }),
    field('Where you were', place, 'The room the phone was in.'),
    placeList,
    chips({
      legend: 'Windows',
      choices: WINDOWS.map((w) => [w, WINDOW_LABEL[w]] as const),
      selected: [incident.windows],
      onChange: ([w]) => {
        if (w !== undefined) void save({ windows: w });
      },
    }),
    field(
      'Where it seemed to come from',
      source,
      'For example: above, the site next door, the street.',
    ),
    chips({
      legend: 'What it did',
      choices: EFFECTS.map((e) => [e, EFFECT_LABEL[e]] as const),
      selected: incident.effects,
      multiple: true,
      onChange: (effects) => void save({ effects }),
    }),
    chips({
      legend: 'How loud it seemed',
      hint: '1 is just audible, 5 is very loud. Your impression, kept apart from the measurement.',
      choices: (['1', '2', '3', '4', '5'] as const).map((n) => [n, n] as const),
      selected: incident.loudness === null ? [] : [String(incident.loudness) as '1'],
      onChange: ([n]) => {
        if (n !== undefined) void save({ loudness: Number(n) });
      },
    }),
    field('Note', note, 'What it sounded like, in plain words.'),
    saved,
    h(
      'div',
      { class: 'row' },
      h('a', { class: 'button primary', href: '#/' }, 'Done'),
      h('a', { class: 'button', href: '#/entries' }, 'All entries'),
    ),
    h(
      'button',
      {
        type: 'button',
        class: 'link',
        onclick: () => {
          void confirmDialog(
            'Delete this entry?',
            'The entry and any clip with it are removed for good.',
            'Delete entry',
          ).then(async (yes) => {
            if (!yes) return;
            await deleteIncident(incident);
            announce('Entry deleted.');
            location.hash = '#/entries';
          });
        },
      },
      'Delete this entry',
    ),
  );

  return () => {
    if (clipUrl !== null) URL.revokeObjectURL(clipUrl);
  };
}
