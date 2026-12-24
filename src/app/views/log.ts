import { sha256Hex } from '../../core/archive.ts';
import type { LiveLevel } from '../../core/dsp/meter.ts';
import type { Baseline, Incident } from '../../core/model.ts';
import { type Processing, incomparable, processing } from '../../core/relative.ts';
import { duration, hhmmss, localParts } from '../../core/time.ts';
import { CLIP_MAX_SECONDS, Capture, checkClock, clipsSupported } from '../audio/capture.ts';
import {
  getSettings,
  listBaselines,
  listIncidents,
  putIncident,
  requestPersistence,
  storageStatus,
  updateSettings,
} from '../db.ts';
import { announce, append, clear, h } from '../dom.ts';
import type { Cleanup } from '../main.ts';
import {
  confirmDialog,
  deviceTimeZone,
  errorCard,
  offsetMinutesAt,
  setMicLive,
  signed,
  stopwatch,
  uuid,
} from '../ui.ts';

/** An entry stops itself after this long. The screen has to stay on, and nobody means to log for longer. */
const MAX_SECONDS = 2 * 3600;
/** Remind about a backup after this many new entries, or this many days with any new entry. */
const REMIND_AFTER_ENTRIES = 10;
const REMIND_AFTER_DAYS = 14;

const TAG: Record<Processing, [string, string]> = {
  off: ['off', 'ok'],
  on: ['ON', 'bad'],
  unknown: ['not reported', 'unknown'],
};

export async function logView(main: HTMLElement): Promise<Cleanup | undefined> {
  let capture: Capture | null = null;
  let ticker = 0;
  let disposed = false;

  const stopTicker = (): void => {
    window.clearInterval(ticker);
  };

  async function idle(message?: HTMLElement): Promise<void> {
    stopTicker();
    setMicLive(null);
    clear(main);
    const [incidents, baselines, settings, storage] = await Promise.all([
      listIncidents(),
      listBaselines(),
      getSettings(),
      storageStatus(),
    ]);
    if (disposed) return;

    const start = h(
      'button',
      { type: 'button', class: 'big primary', id: 'start', onclick: () => void begin(baselines) },
      'Start',
      h('small', {}, 'Log a noise that is happening now'),
    );
    append(main, [
      h('h1', {}, 'Log a noise'),
      message ?? null,
      start,
      h(
        'p',
        { class: 'muted' },
        'Tap Start, then Stop when it ends. The microphone measures the level. No audio is kept unless you choose to keep a clip.',
      ),
      h('a', { class: 'button wide', href: '#/new' }, 'Add an entry from memory'),
    ]);

    if (baselines.length === 0) {
      main.append(
        h(
          'div',
          { class: 'card notice' },
          h('p', {}, h('strong', {}, 'No quiet baseline yet. ')),
          h(
            'p',
            { class: 'small' },
            'When the room is quiet, record 30 seconds of it in Setup. Entries are then described as so many decibels above that. Until then they are compared with their own quietest moments.',
          ),
          h('a', { href: '#/setup' }, 'Go to Setup'),
        ),
      );
    }

    const newSince = incidents.length - settings.lastExportCount;
    const lastExport = settings.lastExportUtc === null ? null : Date.parse(settings.lastExportUtc);
    const daysSince = lastExport === null ? Infinity : (Date.now() - lastExport) / 86_400_000;
    if (
      incidents.length > 0 &&
      (newSince >= REMIND_AFTER_ENTRIES || (newSince > 0 && daysSince >= REMIND_AFTER_DAYS))
    ) {
      main.append(
        h(
          'div',
          { class: 'card notice', id: 'backup-reminder' },
          h(
            'p',
            {},
            lastExport === null
              ? `This log has ${incidents.length} entries and has never been backed up. It exists only on this device.`
              : `${newSince} entries since the last backup, ${Math.floor(daysSince)} days ago.`,
          ),
          h('a', { href: '#/report' }, 'Download a backup'),
        ),
      );
    }
    if (
      storage.quotaBytes !== null &&
      storage.usedBytes !== null &&
      storage.usedBytes > 0.8 * storage.quotaBytes
    ) {
      main.append(
        h(
          'div',
          { class: 'card notice bad' },
          h(
            'p',
            {},
            'Storage for this app is nearly full. Download a backup, then delete old clips.',
          ),
        ),
      );
    }

    main.append(
      h(
        'div',
        { class: 'card' },
        h('h2', {}, 'What the level means'),
        h(
          'p',
          { class: 'small' },
          'A phone microphone is not calibrated, and the phone and browser may change its signal, so this app cannot tell you decibels of sound pressure. It can tell you how much louder the room was than when it is quiet, and that is what it reports.',
        ),
        h('a', { href: '#/setup', class: 'small' }, 'More about the limits'),
      ),
    );

    const latest = incidents[0];
    if (latest !== undefined) {
      const p = localParts(Date.parse(latest.startUtc), latest.utcOffsetMinutes);
      main.append(
        h(
          'p',
          { class: 'muted small' },
          `${incidents.length} ${incidents.length === 1 ? 'entry' : 'entries'} so far. Latest: `,
          h(
            'a',
            { href: `#/entry/${latest.id}` },
            `${hhmmss(p).slice(0, 5)}, ${duration(latest.durationSeconds)}`,
          ),
          '.',
        ),
      );
    }
  }

  async function begin(baselines: Baseline[]): Promise<void> {
    const button = document.getElementById('start') as HTMLButtonElement | null;
    if (button !== null) button.disabled = true;
    let session: Capture;
    try {
      session = await Capture.start();
    } catch (error) {
      await idle(errorCard(error));
      return;
    }
    if (disposed) {
      session.cancel();
      return;
    }
    capture = session;
    // Checked in the background: the entry must not wait for the network.
    const clock = checkClock();
    recording(session, baselines, clock);
  }

  function recording(
    session: Capture,
    baselines: Baseline[],
    clock: ReturnType<typeof checkClock>,
  ): void {
    clear(main);
    const proc = processing(session.info);
    const baseline =
      baselines.find((b) => incomparable(session.info, b.capture).length === 0) ?? null;
    let quietest = Infinity;
    let clipState: 'none' | 'recording' | 'kept' = 'none';
    let stopping = false;

    const banner = (): void => {
      setMicLive(
        clipState === 'recording'
          ? `Microphone on. Recording an audio clip: ${stopwatch(session.clipSeconds ?? 0)} of ${stopwatch(CLIP_MAX_SECONDS)}.`
          : clipState === 'kept'
            ? 'Microphone on. Measuring the level. One audio clip has been kept.'
            : 'Microphone on. Measuring the level only. No audio is being kept.',
      );
    };
    banner();
    announce('Logging started. Microphone on.');

    const timer = h('p', { class: 'timer', role: 'timer', 'aria-label': 'Elapsed time' }, '00:00');
    const started = h(
      'p',
      { class: 'muted' },
      `Started ${hhmmss(localParts(session.startedAt.getTime(), offsetMinutesAt(session.startedAt)))}`,
    );
    const levelNow = h('span', { class: 'level-now' }, '\u2026');
    const levelLabel = h(
      'span',
      { class: 'muted' },
      baseline === null
        ? ' dB above the quietest moment so far'
        : " dB above the room's quiet baseline",
    );
    const bar = h('div', {});
    const meter = h(
      'div',
      {
        class: 'meter',
        role: 'meter',
        'aria-label': 'Level now',
        'aria-valuemin': 0,
        'aria-valuemax': 60,
        'aria-valuenow': 0,
      },
      bar,
    );
    const warning = h('p', { class: 'error', role: 'alert' });
    const interruption = h('p', { class: 'error', role: 'alert' });

    const status = h(
      'ul',
      { class: 'status-list' },
      ...(
        [
          ['Automatic gain control', proc.autoGainControl],
          ['Noise suppression', proc.noiseSuppression],
          ['Echo cancellation', proc.echoCancellation],
        ] as const
      ).map(([name, state]) =>
        h('li', {}, name, h('span', { class: `tag ${TAG[state][1]}` }, TAG[state][0])),
      ),
    );
    const statusNote = h(
      'p',
      { class: 'small muted' },
      proc.overall === 'off'
        ? 'The browser says it is not altering the signal. The phone itself may still be.'
        : proc.overall === 'on'
          ? 'The browser is altering the signal even though it was asked not to. Times will be right. Levels will be flattened and are flagged as unreliable.'
          : 'The browser did not say whether it is altering the signal. Levels are flagged accordingly.',
    );

    const clipButton = h(
      'button',
      { type: 'button', class: 'wide', id: 'clip' },
      `Keep a ${CLIP_MAX_SECONDS}-second audio clip`,
    );
    const clipNote = h(
      'p',
      { class: 'small muted' },
      'A clip records the sound itself, including any voices. Keep one only if you need it. You can delete it later.',
    );
    const updateClip = (): void => {
      clipButton.textContent =
        clipState === 'none'
          ? `Keep a ${CLIP_MAX_SECONDS}-second audio clip`
          : clipState === 'recording'
            ? 'Stop the clip now'
            : 'Discard the clip';
      banner();
    };
    session.onClipEnd = () => {
      if (clipState === 'recording') {
        clipState = 'kept';
        announce('Clip finished.');
        updateClip();
      }
    };
    clipButton.addEventListener('click', () => {
      if (clipState === 'none') {
        session.startClip();
        clipState = 'recording';
        announce('Recording an audio clip.');
        updateClip();
      } else if (clipState === 'recording') {
        void session.stopClip();
      } else {
        void session.discardClip().then(() => {
          clipState = 'none';
          // One clip per entry. Once discarded it cannot be re-recorded in this entry.
          clipButton.disabled = true;
          clipButton.textContent = 'Clip discarded';
          announce('Clip discarded.');
          banner();
        });
      }
    });

    const stop = h(
      'button',
      { type: 'button', class: 'big stop', id: 'stop' },
      'Stop',
      h('small', {}, 'and save this entry'),
    );
    const cancel = h('button', { type: 'button', class: 'link' }, 'Discard without saving');

    append(main, [
      h('h1', {}, 'Logging'),
      timer,
      started,
      stop,
      h('div', { class: 'card' }, h('p', {}, levelNow, levelLabel), meter, warning, interruption),
      clipsSupported() ? h('div', { class: 'card' }, clipButton, clipNote) : null,
      h(
        'div',
        { class: 'card' },
        h('h2', {}, 'What the browser is doing to the signal'),
        status,
        statusNote,
      ),
      cancel,
    ]);
    stop.focus();

    session.onLive = (live: LiveLevel) => {
      if (live.seconds > 1.5 && live.laf < quietest) quietest = live.laf;
      const reference = baseline?.level.leqA ?? quietest;
      if (Number.isFinite(reference)) {
        const above = Math.round(live.laf - reference);
        levelNow.textContent = signed(above);
        bar.style.width = `${Math.max(0, Math.min(100, (above / 60) * 100))}%`;
        meter.setAttribute('aria-valuenow', String(Math.max(0, Math.min(60, above))));
        meter.setAttribute('aria-valuetext', `${above} decibels above the reference`);
      }
      if (live.clippedSince > 0) {
        warning.textContent =
          'Too loud for the microphone: the input hit its maximum. The real level is higher than shown.';
      }
    };
    session.onInterruption = (message) => {
      interruption.textContent = message ?? '';
    };

    ticker = window.setInterval(() => {
      timer.textContent = stopwatch(session.elapsedSeconds);
      if (clipState === 'recording') banner();
      if (session.elapsedSeconds >= MAX_SECONDS) void finish();
    }, 250);

    async function finish(): Promise<void> {
      if (stopping) return;
      stopping = true;
      stop.disabled = true;
      stopTicker();
      try {
        const result = await session.stop();
        capture = null;
        setMicLive(null);
        const settings = await getSettings();
        const id = uuid();
        const clipId = uuid();
        const incident: Incident = {
          id,
          kind: 'measured',
          startUtc: result.startedAt.toISOString(),
          endUtc: result.endedAt.toISOString(),
          timeZone: deviceTimeZone(),
          utcOffsetMinutes: offsetMinutesAt(result.startedAt),
          durationSeconds: Math.round(result.wallSeconds * 10) / 10,
          timesEstimated: false,
          clockCheck: await Promise.race([
            clock,
            new Promise<null>((r) =>
              window.setTimeout(() => {
                r(null);
              }, 1500),
            ),
          ]),
          category: 'other',
          place: settings.lastPlace,
          windows: settings.lastWindows,
          sourceDescription: '',
          effects: [],
          loudness: null,
          note: '',
          level: result.summary,
          capture: session.info,
          wallSeconds: Math.round(result.wallSeconds * 10) / 10,
          clip:
            result.clip === null
              ? null
              : {
                  id: clipId,
                  mime: result.clip.mime,
                  bytes: result.clip.data.byteLength,
                  seconds: result.clip.seconds,
                  sha256: await sha256Hex(result.clip.data),
                  offsetSeconds: result.clip.offsetSeconds,
                },
          createdUtc: new Date().toISOString(),
          editedUtc: null,
        };
        await putIncident(
          incident,
          result.clip === null
            ? undefined
            : { id: clipId, mime: result.clip.mime, data: result.clip.data },
        );
        void requestPersistence();
        announce(`Saved. ${duration(incident.durationSeconds)}.`);
        location.hash = `#/entry/${id}`;
      } catch (error) {
        session.cancel();
        capture = null;
        await idle(errorCard(error));
      }
    }

    stop.addEventListener('click', () => void finish());
    cancel.addEventListener('click', () => {
      void confirmDialog('Discard this entry?', 'Nothing from it will be saved.', 'Discard').then(
        (yes) => {
          if (!yes || stopping) return;
          stopping = true;
          session.cancel();
          capture = null;
          void idle();
        },
      );
    });
  }

  await idle();
  void updateSettings({});
  return () => {
    disposed = true;
    stopTicker();
    capture?.cancel();
    capture = null;
    setMicLive(null);
  };
}
