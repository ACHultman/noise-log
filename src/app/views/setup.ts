import { type Baseline, type Calibration, WINDOWS } from '../../core/model.ts';
import { processing } from '../../core/relative.ts';
import { hhmm, isoDate, localParts } from '../../core/time.ts';
import {
  type Theme,
  deleteBaseline,
  deleteEverything,
  getCalibration,
  getSettings,
  listBaselines,
  listIncidents,
  putBaseline,
  requestPersistence,
  setCalibration,
  storageStatus,
  updateSettings,
} from '../db.ts';
import { announce, h } from '../dom.ts';
import type { Cleanup } from '../main.ts';
import { timedMeasurement } from '../measure.ts';
import {
  APP_VERSION,
  COMMIT,
  applyTheme,
  bytes,
  chips,
  confirmDialog,
  deviceTimeZone,
  errorCard,
  field,
  offsetMinutesAt,
  uuid,
} from '../ui.ts';

// Set when the app is built (vite.config.ts). The released build has the literal `false` here,
// so the bundler drops the other branch and the code it would have loaded.
declare const __CROWD_ON__: boolean;

const BASELINE_SECONDS = 30;
const CHECK_SECONDS = 5;
const CALIBRATION_SECONDS = 10;
const WINDOW_LABEL = { closed: 'Closed', open: 'Open', unknown: 'Not sure' } as const;

interface InstallPrompt extends Event {
  prompt: () => Promise<void>;
}
let installPrompt: InstallPrompt | null = null;
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  installPrompt = event as InstallPrompt;
});

export async function setupView(main: HTMLElement): Promise<Cleanup | undefined> {
  const signal: { cancelled: boolean; cancel?: () => void } = { cancelled: false };
  const settings = await getSettings();
  let place = settings.lastPlace;
  let windows = settings.lastWindows;

  main.append(h('h1', {}, 'Setup'));

  // ---- microphone check ----
  const checkSlot = h('div', {});
  const checkResult = h('div', { id: 'check-result' });
  const checkButton = h(
    'button',
    { type: 'button', id: 'mic-check' },
    `Check the microphone (${CHECK_SECONDS} s)`,
  );
  checkButton.addEventListener('click', () => {
    checkButton.disabled = true;
    checkResult.replaceChildren();
    timedMeasurement(
      checkSlot,
      CHECK_SECONDS,
      'Checking what the browser does to the microphone signal.',
      signal,
    )
      .then((result) => {
        if (result === null) return;
        const p = processing(result.info);
        const line = (name: string, state: string): HTMLElement =>
          h('tr', {}, h('th', { scope: 'row' }, name), h('td', {}, state));
        checkResult.replaceChildren(
          h(
            'table',
            { class: 'plain' },
            h(
              'tbody',
              {},
              line(
                'Automatic gain control',
                p.autoGainControl === 'unknown' ? 'not reported' : p.autoGainControl,
              ),
              line(
                'Noise suppression',
                p.noiseSuppression === 'unknown' ? 'not reported' : p.noiseSuppression,
              ),
              line(
                'Echo cancellation',
                p.echoCancellation === 'unknown' ? 'not reported' : p.echoCancellation,
              ),
              line('Sample rate', `${result.info.sampleRate} Hz`),
              line('Browser', result.info.browser),
              line(
                'Signal',
                result.summary.leqA <= -85
                  ? 'almost silent: is the microphone covered or muted?'
                  : result.summary.clippedSamples > 0
                    ? 'reached full scale: too loud to measure'
                    : 'present',
              ),
            ),
          ),
          h(
            'p',
            { class: 'small' },
            p.overall === 'off'
              ? 'The browser says all three are off. That is the best a web page can get. The phone maker\u2019s own tuning of the microphone still applies and cannot be seen from here.'
              : p.overall === 'on'
                ? 'The browser left processing on although it was asked not to. Entries will have correct times, and their levels will be flagged as unreliable.'
                : 'This browser does not report all three. Safari reports only echo cancellation; switching that off is what removes its voice processing. Entries are flagged "processing not reported".',
          ),
        );
      })
      .catch((error: unknown) => {
        checkResult.replaceChildren(errorCard(error));
      })
      .finally(() => {
        checkButton.disabled = false;
      });
  });
  main.append(
    h('h2', {}, 'Microphone'),
    h(
      'p',
      { class: 'small muted' },
      'The app asks the browser to turn off automatic gain control, noise suppression and echo cancellation. This shows what the browser says it did.',
    ),
    checkButton,
    checkSlot,
    checkResult,
  );

  // ---- baseline ----
  const baselineSlot = h('div', {});
  const baselineList = h('div', { id: 'baselines' });
  const baselineError = h('div', {});
  const placeInput = h('input', {
    type: 'text',
    value: place,
    maxlength: 80,
    autocomplete: 'off',
    placeholder: 'Bedroom',
  });
  placeInput.addEventListener('change', () => {
    place = placeInput.value.trim();
    void updateSettings({ lastPlace: place });
  });

  async function drawBaselines(): Promise<void> {
    const baselines = await listBaselines();
    if (baselines.length === 0) {
      baselineList.replaceChildren(h('p', { class: 'muted' }, 'No baseline yet.'));
      return;
    }
    baselineList.replaceChildren(
      h(
        'ul',
        { class: 'entry-list' },
        ...baselines.map((b) => {
          const p = localParts(Date.parse(b.startUtc), b.utcOffsetMinutes);
          return h(
            'li',
            { class: 'card' },
            h('strong', {}, `${isoDate(p)} ${hhmm(p)}`),
            ` \u00b7 ${b.place || 'place not given'} \u00b7 windows ${WINDOW_LABEL[b.windows].toLowerCase()}`,
            h('br', {}),
            h(
              'span',
              { class: 'small muted' },
              `LAeq ${b.level.leqA} dBFS, steadiness (L10 minus L90) ${b.level.l10 !== null && b.level.l90 !== null ? Math.round(b.level.l10 - b.level.l90) : '?'} dB. ${b.capture.browser}.`,
            ),
            h('br', {}),
            h(
              'button',
              {
                type: 'button',
                class: 'link',
                onclick: () => {
                  void confirmDialog(
                    'Delete this baseline?',
                    'Entries compared with it will be compared with another baseline, or with their own quietest moments.',
                    'Delete baseline',
                  ).then(async (yes) => {
                    if (!yes) return;
                    await deleteBaseline(b.id);
                    await drawBaselines();
                  });
                },
              },
              'Delete',
            ),
          );
        }),
      ),
    );
  }

  const baselineButton = h(
    'button',
    { type: 'button', class: 'primary', id: 'baseline' },
    `Record ${BASELINE_SECONDS} s of the quiet room`,
  );
  baselineButton.addEventListener('click', () => {
    baselineButton.disabled = true;
    baselineError.replaceChildren();
    timedMeasurement(
      baselineSlot,
      BASELINE_SECONDS,
      'Measuring the quiet room. Stay still and say nothing.',
      signal,
    )
      .then(async (result) => {
        if (result === null) return;
        const baseline: Baseline = {
          id: uuid(),
          startUtc: result.startedAt.toISOString(),
          timeZone: deviceTimeZone(),
          utcOffsetMinutes: offsetMinutesAt(result.startedAt),
          place,
          windows,
          level: result.summary,
          capture: result.info,
        };
        await putBaseline(baseline);
        void requestPersistence();
        announce('Baseline saved.');
        if (
          result.summary.l10 !== null &&
          result.summary.l90 !== null &&
          result.summary.l10 - result.summary.l90 > 10
        ) {
          baselineError.replaceChildren(
            h(
              'p',
              { class: 'card notice' },
              'Saved, but the room was not steady: the level moved by more than 10 dB during the recording. Consider deleting it and trying again when it is quieter.',
            ),
          );
        }
        await drawBaselines();
      })
      .catch((error: unknown) => {
        baselineError.replaceChildren(errorCard(error));
      })
      .finally(() => {
        baselineButton.disabled = false;
      });
  });

  main.append(
    h('h2', {}, 'Quiet baseline'),
    h(
      'p',
      { class: 'small muted' },
      'Record the room when it is as quiet as it gets, ideally at the hour the noise usually happens, with the phone where you would normally leave it. Entries are then described as so many decibels above this. Make one for each room you log from. Make a new one if you change phone or browser.',
    ),
    field('Where the phone is', placeInput),
    chips({
      legend: 'Windows',
      choices: WINDOWS.map((w) => [w, WINDOW_LABEL[w]] as const),
      selected: [windows],
      onChange: ([w]) => {
        if (w !== undefined) {
          windows = w;
          void updateSettings({ lastWindows: w });
        }
      },
    }),
    h('div', { class: 'row' }, baselineButton),
    baselineSlot,
    baselineError,
    baselineList,
  );
  await drawBaselines();

  // ---- calibration ----
  const calSlot = h('div', {});
  const calState = h('div', { id: 'calibration-state' });
  const reference = h('input', {
    type: 'number',
    inputmode: 'decimal',
    min: 30,
    max: 120,
    step: 0.1,
    placeholder: '65.0',
  });
  const tolerance = h('input', {
    type: 'number',
    inputmode: 'decimal',
    min: 0.1,
    max: 10,
    step: 0.1,
    value: 2,
  });
  const description = h('input', {
    type: 'text',
    maxlength: 200,
    placeholder: 'Make and model of the meter',
  });
  const calButton = h(
    'button',
    { type: 'button', id: 'calibrate' },
    `Measure ${CALIBRATION_SECONDS} s beside the meter`,
  );

  async function drawCalibration(): Promise<void> {
    const c = await getCalibration();
    if (c === null) {
      calState.replaceChildren(
        h('p', { class: 'muted' }, 'Not calibrated. Levels are shown as differences only.'),
      );
      return;
    }
    const p = localParts(Date.parse(c.atUtc), offsetMinutesAt(new Date(c.atUtc)));
    calState.replaceChildren(
      h(
        'p',
        {},
        `Calibrated ${isoDate(p)} at ${c.referenceDbA} dB(A) against: ${c.referenceDescription || 'a meter, not described'} (\u00b1${c.referenceToleranceDb} dB). `,
        h(
          'button',
          {
            type: 'button',
            class: 'link',
            onclick: () => {
              void setCalibration(null).then(drawCalibration);
            },
          },
          'Remove',
        ),
      ),
    );
  }

  calButton.addEventListener('click', () => {
    const ref = Number(reference.value);
    const tol = Number(tolerance.value);
    if (!(ref >= 30 && ref <= 120) || !(tol > 0 && tol <= 10)) {
      calSlot.replaceChildren(
        h(
          'p',
          { class: 'error', role: 'alert' },
          'Enter what the meter reads, between 30 and 120 dB(A), and its tolerance.',
        ),
      );
      return;
    }
    calButton.disabled = true;
    timedMeasurement(calSlot, CALIBRATION_SECONDS, 'Measuring beside the reference meter.', signal)
      .then(async (result) => {
        if (result === null) return;
        const p = processing(result.info);
        if (
          p.overall === 'on' ||
          (result.info.autoGainControl !== false && result.info.echoCancellation !== false)
        ) {
          calSlot.replaceChildren(
            h(
              'p',
              { class: 'error', role: 'alert' },
              'Not calibrated: the browser did not confirm that its processing is off, so a fixed offset would be wrong.',
            ),
          );
          return;
        }
        if (
          result.summary.clippedSamples > 0 ||
          result.summary.leqA <= -85 ||
          (result.summary.l10 !== null &&
            result.summary.l90 !== null &&
            result.summary.l10 - result.summary.l90 > 6)
        ) {
          calSlot.replaceChildren(
            h(
              'p',
              { class: 'error', role: 'alert' },
              'Not calibrated: the sound was not steady, was too loud for the microphone, or was missing. Use a steady source such as a fan or pink noise.',
            ),
          );
          return;
        }
        const calibration: Calibration = {
          id: uuid(),
          atUtc: result.startedAt.toISOString(),
          referenceDbA: ref,
          measuredLeqA: result.summary.leqA,
          referenceToleranceDb: tol,
          referenceDescription: description.value.trim(),
          capture: result.info,
        };
        await setCalibration(calibration);
        announce('Calibration saved.');
        await drawCalibration();
      })
      .catch((error: unknown) => {
        calSlot.replaceChildren(errorCard(error));
      })
      .finally(() => {
        calButton.disabled = false;
      });
  });

  main.append(
    h(
      'details',
      { id: 'calibration' },
      h('summary', {}, 'Calibration against a meter you own'),
      h(
        'p',
        { class: 'small' },
        'Skip this unless you have a real sound level meter. Put the phone and the meter side by side near a steady sound of about the loudness you want to measure. Read the meter\u2019s A-weighted level, enter it, and measure. Estimates in dB(A) then appear beside the relative figures, with an uncertainty: the meter\u2019s tolerance combined with 3 dB for the phone, more when the level is far from the one calibrated at. One point does not make a phone a meter.',
      ),
      field('The meter reads, dB(A)', reference),
      field(
        'The meter\u2019s stated tolerance, \u00b1 dB',
        tolerance,
        'From its manual. About 1 for Class 1, 1.5 to 2 for Class 2.',
      ),
      field('What the meter is', description),
      h('div', { class: 'row' }, calButton),
      calSlot,
      calState,
    ),
  );
  await drawCalibration();

  // ---- appearance ----
  main.append(
    chips<Theme>({
      legend: 'Appearance',
      hint: 'Automatic is dark from 8 pm to 8 am, and otherwise follows the phone.',
      choices: [
        ['auto', 'Automatic'],
        ['dark', 'Dark'],
        ['light', 'Light'],
      ],
      selected: [settings.theme],
      onChange: ([theme]) => {
        if (theme !== undefined) void updateSettings({ theme }).then(applyTheme);
      },
    }),
  );

  // ---- install ----
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const standalone = window.matchMedia('(display-mode: standalone)').matches;
  main.append(
    h('h2', {}, 'On your home screen'),
    standalone
      ? h('p', { class: 'muted' }, 'Installed. It works without a connection.')
      : installPrompt !== null
        ? h(
            'button',
            { type: 'button', onclick: () => void installPrompt?.prompt() },
            'Install noise-log',
          )
        : h(
            'p',
            { class: 'small muted' },
            ios
              ? 'In Safari: Share, then Add to Home Screen. On iPhone, an installed web app loses the microphone when it goes to the background, so keep it open while logging.'
              : 'Use the browser menu: Install app, or Add to Home screen. It then opens like an app and works without a connection.',
          ),
  );

  // ---- storage ----
  const [status, incidents] = await Promise.all([storageStatus(), listIncidents()]);
  const clipBytes = incidents.reduce((t, i) => t + (i.clip?.bytes ?? 0), 0);
  main.append(
    h('h2', {}, 'Storage and privacy'),
    h(
      'p',
      { class: 'small' },
      'Everything is stored in this browser on this device. There is no account and no server: the app makes no network requests except to load itself and, when you start an entry, to read the time from its own web server.',
    ),
    h(
      'table',
      { class: 'plain' },
      h(
        'tbody',
        {},
        h('tr', {}, h('th', { scope: 'row' }, 'Entries'), h('td', {}, String(incidents.length))),
        h(
          'tr',
          {},
          h('th', { scope: 'row' }, 'Clips kept'),
          h('td', {}, `${incidents.filter((i) => i.clip !== null).length} (${bytes(clipBytes)})`),
        ),
        h(
          'tr',
          {},
          h('th', { scope: 'row' }, 'Used by this site'),
          h('td', {}, `${bytes(status.usedBytes)} of about ${bytes(status.quotaBytes)}`),
        ),
        h(
          'tr',
          {},
          h('th', { scope: 'row' }, 'Protected from clean-up'),
          h(
            'td',
            {},
            status.persistent === null
              ? 'unknown'
              : status.persistent
                ? 'yes'
                : 'no: the browser may delete this if the device runs short of space, and Safari deletes unused site data after some weeks. Download backups.',
          ),
        ),
        h(
          'tr',
          {},
          h('th', { scope: 'row' }, 'Last backup'),
          h(
            'td',
            {},
            settings.lastExportUtc === null ? 'never' : settings.lastExportUtc.slice(0, 10),
          ),
        ),
      ),
    ),
    h(
      'div',
      { class: 'row' },
      h('a', { class: 'button', href: '#/report' }, 'Download a backup'),
      h(
        'button',
        {
          type: 'button',
          class: 'danger',
          id: 'delete-all',
          onclick: () => {
            void confirmDialog(
              'Delete everything?',
              `Every entry, clip, baseline and setting on this device is removed for good. Backups you downloaded are not touched.${
                __CROWD_ON__ ? ' Records you shared to the map are deleted from it first.' : ''
              }`,
              'Delete everything',
            ).then(async (yes) => {
              if (!yes) return;
              if (__CROWD_ON__) {
                // What was shared has to be withdrawn first: afterwards this device cannot prove it was its own.
                const problem = await (await import('./crowd.ts')).withdrawEverything();
                if (problem !== null) {
                  announce(`Nothing was deleted. ${problem}`);
                  document
                    .getElementById('delete-all')
                    ?.after(
                      errorCard(
                        new Error(
                          `Nothing was deleted, because the records you shared to the map could not be withdrawn first. ${problem}`,
                        ),
                      ),
                    );
                  return;
                }
              }
              await deleteEverything();
              announce('Everything deleted.');
              location.hash = '#/';
            });
          },
        },
        'Delete everything',
      ),
    ),
  );

  // ---- limits ----
  main.append(
    h('h2', {}, 'What a phone cannot tell you'),
    h(
      'ul',
      { class: 'small' },
      h(
        'li',
        {},
        'Decibels of sound pressure. The microphone is not calibrated, and one phone differs from the next by several decibels.',
      ),
      h(
        'li',
        {},
        'Whether a by-law limit was exceeded. The city measures with an approved sound level meter; a phone is not one.',
      ),
      h(
        'li',
        {},
        'Much about deep bass. Phones are built for speech: Android\u2019s compatibility rules ask for a flat response only from 100 Hz to 4 kHz and allow 20 dB either way below 100 Hz, which is where subwoofers and footsteps live. Treat the two lowest bands as indications.',
      ),
      h(
        'li',
        {},
        'Very quiet rooms. Below roughly 30 dB(A) the microphone\u2019s own hiss is what gets measured, so a quiet baseline reads louder than the room and differences come out smaller.',
      ),
      h(
        'li',
        {},
        'Very loud sound. The input can reach its maximum; when it does the entry is flagged.',
      ),
      h(
        'li',
        {},
        'Anything while the screen is locked or the app is in the background. The browser stops the microphone. Gaps are recorded.',
      ),
      h('li', {}, 'Where a sound came from. That is your description, and the report says so.'),
    ),
    h(
      'p',
      { class: 'small' },
      h(
        'a',
        {
          href: 'https://github.com/ACHultman/noise-log/blob/main/docs/measurement.md',
          rel: 'noopener noreferrer',
          target: '_blank',
        },
        'How it measures, with sources',
      ),
    ),
    h(
      'p',
      { class: 'small muted', id: 'version' },
      `noise-log ${APP_VERSION} (${COMMIT}). MIT licence. `,
      h(
        'a',
        {
          href: 'https://github.com/ACHultman/noise-log',
          rel: 'noopener noreferrer',
          target: '_blank',
        },
        'Source',
      ),
    ),
  );

  return () => {
    signal.cancelled = true;
    signal.cancel?.();
  };
}
