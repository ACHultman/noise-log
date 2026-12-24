import { defineConfig } from '@playwright/test';

const base = process.env['BASE_URL'] ?? 'http://localhost:47613/';
const local = process.env['BASE_URL'] === undefined;
const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 2 };

export default defineConfig({
  testDir: 'test/e2e',
  timeout: 90_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  forbidOnly: process.env['CI'] !== undefined,
  retries: process.env['CI'] !== undefined ? 1 : 0,
  reporter: process.env['CI'] !== undefined ? [['github'], ['list']] : 'list',
  use: { baseURL: base, trace: 'retain-on-failure', serviceWorkers: 'allow' },
  projects: [
    {
      name: 'chromium',
      use: {
        ...phone,
        browserName: 'chromium',
        launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] },
      },
      testIgnore: /real-capture/,
    },
    {
      name: 'firefox',
      use: {
        ...phone,
        browserName: 'firefox',
        launchOptions: {
          firefoxUserPrefs: { 'media.autoplay.default': 0, 'media.autoplay.blocking_policy': 0 },
        },
      },
      testIgnore: /real-capture/,
    },
    { name: 'webkit', use: { ...phone, browserName: 'webkit' }, testIgnore: /real-capture/ },
    {
      // Chromium's own fake microphone, fed a WAV file, through the real
      // getUserMedia. The other projects replace getUserMedia with a
      // synthesised stream, so this is the one that exercises the constraints.
      name: 'chromium-real-capture',
      testMatch: /real-capture/,
      use: {
        ...phone,
        browserName: 'chromium',
        permissions: ['microphone'],
        launchOptions: {
          args: [
            '--use-fake-ui-for-media-stream',
            '--use-fake-device-for-media-stream',
            `--use-file-for-fake-audio-capture=${new URL('./test-results/tone-1k.wav', import.meta.url).pathname}`,
          ],
        },
      },
    },
  ],
  ...(local
    ? {
        globalSetup: './test/e2e/global-setup.ts',
        webServer: {
          command: 'npm run build:web && npm run preview',
          url: base,
          reuseExistingServer: false,
          timeout: 120_000,
        },
      }
    : { globalSetup: './test/e2e/global-setup.ts' }),
});
