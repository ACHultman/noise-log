import { type Page, expect, test as base } from '@playwright/test';

/**
 * A stand-in for the microphone that works the same in every engine: a 1 kHz
 * oscillator into a MediaStreamAudioDestinationNode, handed back from
 * getUserMedia. Everything after getUserMedia is the app's real code: the
 * AudioWorklet, the meter, the storage. The level is known, so the tests can
 * say what the meter must read.
 *
 * What this cannot show is what a real phone does to a real signal.
 */
export interface FakeMic {
  /** Sine amplitude, 0..1. 0.1 is -23.0 dBFS. */
  amplitude?: number;
  /** What track.getSettings() reports. Omitted keys are not reported at all. */
  settings?: Record<string, boolean | number>;
  /** Make getUserMedia reject with a DOMException of this name. */
  reject?: string;
}

export async function installFakeMic(page: Page, options: FakeMic = {}): Promise<void> {
  await page.addInitScript((opts: FakeMic) => {
    const state = {
      constraints: null as unknown,
      calls: 0,
      gain: null as GainNode | null,
      amplitude: opts.amplitude ?? 0.1,
      liveTracks: 0,
    };
    (window as unknown as { __mic: typeof state }).__mic = state;
    const fake = async (constraints: MediaStreamConstraints): Promise<MediaStream> => {
      state.constraints = constraints;
      state.calls++;
      if (opts.reject !== undefined) throw new DOMException('refused by the test', opts.reject);
      const context = new AudioContext();
      const oscillator = context.createOscillator();
      oscillator.frequency.value = 1000;
      const gain = context.createGain();
      gain.gain.value = state.amplitude;
      state.gain = gain;
      const destination = context.createMediaStreamDestination();
      oscillator.connect(gain).connect(destination);
      oscillator.start();
      await context.resume();
      const track = destination.stream.getAudioTracks()[0] as MediaStreamTrack;
      track.getSettings = () => opts.settings ?? {};
      state.liveTracks++;
      const stop = track.stop.bind(track);
      track.stop = () => {
        state.liveTracks--;
        stop();
        void context.close();
      };
      return destination.stream;
    };
    if ((navigator.mediaDevices as MediaDevices | undefined) === undefined) {
      Object.defineProperty(navigator, 'mediaDevices', { value: {}, configurable: true });
    }
    // On the prototype as well: WebKit can hand out a fresh MediaDevices object after a reload from the service worker.
    if (typeof MediaDevices !== 'undefined') {
      Object.defineProperty(MediaDevices.prototype, 'getUserMedia', {
        value: fake,
        configurable: true,
        writable: true,
      });
    }
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      value: fake,
      configurable: true,
    });
  }, options);
}

export async function setAmplitude(page: Page, amplitude: number): Promise<void> {
  await page.evaluate((a) => {
    const mic = (window as unknown as { __mic: { gain: GainNode | null; amplitude: number } })
      .__mic;
    mic.amplitude = a;
    if (mic.gain !== null) mic.gain.gain.value = a;
  }, amplitude);
}

export const ALL_OFF = {
  autoGainControl: false,
  noiseSuppression: false,
  echoCancellation: false,
  sampleRate: 48000,
};

/** Start an entry, let it run, stop it. Leaves the page on the saved entry. */
export async function logFor(page: Page, ms: number): Promise<void> {
  await page.goto('./');
  await page.getByRole('button', { name: /^Start/ }).click();
  await expect(page.locator('#mic-banner')).toBeVisible();
  await page.waitForTimeout(ms);
  await page.getByRole('button', { name: /^Stop/ }).click();
  await expect(page).toHaveURL(/#\/entry\//);
}

/** Read one row of a two-column table by its row header. */
export async function rowValue(page: Page, header: string | RegExp): Promise<string> {
  const row = page.getByRole('row').filter({
    has: page.getByRole('rowheader', { name: header, exact: typeof header === 'string' }),
  });
  return (await row.first().getByRole('cell').first().innerText()).trim();
}

/**
 * Every test fails if the page logs an error, breaks its Content Security
 * Policy or asks another origin for anything.
 */
export const test = base.extend<{ strict: undefined }>({
  strict: [
    async ({ page, baseURL }, use) => {
      const problems: string[] = [];
      const origin = new URL(baseURL ?? 'http://localhost:47613/').origin;
      page.on('console', (message) => {
        if (message.type() === 'error') problems.push(`console: ${message.text()}`);
      });
      page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
      page.on('request', (request) => {
        const url = request.url();
        if (!url.startsWith(origin) && !url.startsWith('blob:') && !url.startsWith('data:')) {
          problems.push(`request to another origin: ${url}`);
        }
      });
      await use(undefined);
      expect(problems, 'no console errors, CSP violations or third-party requests').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
