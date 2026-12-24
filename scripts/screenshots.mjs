// Takes the README screenshots from a local preview build. Run: npm run build:web && node scripts/screenshots.mjs
// The data is examples/sample-log.json (invented) and the "microphone" is a synthesised tone.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright';

const PORT = 47614;
const base = `http://localhost:${PORT}/`;
const out = new URL('../docs/screenshots/', import.meta.url).pathname;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], {
  stdio: 'ignore',
});
try {
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(base)).ok) break;
    } catch {
      await sleep(200);
    }
  }
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: true,
  });
  const page = await context.newPage();
  await page.addInitScript(() => {
    const fake = async () => {
      const context = new AudioContext();
      const noise = context.createBufferSource();
      const buffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
      const data = buffer.getChannelData(0);
      let seed = 7;
      for (let i = 0; i < data.length; i++) {
        seed = (seed * 16807) % 2147483647;
        data[i] = (seed / 2147483647 - 0.5) * 0.2 * (1 + 0.6 * Math.sin(i / 9000));
      }
      noise.buffer = buffer;
      noise.loop = true;
      const low = context.createBiquadFilter();
      low.type = 'lowpass';
      low.frequency.value = 400;
      const gain = context.createGain();
      gain.gain.value = window.__gain ?? 1;
      window.__node = gain;
      const destination = context.createMediaStreamDestination();
      noise.connect(low).connect(gain).connect(destination);
      noise.start();
      await context.resume();
      const track = destination.stream.getAudioTracks()[0];
      track.getSettings = () => ({
        autoGainControl: false,
        noiseSuppression: false,
        echoCancellation: false,
        sampleRate: 48000,
      });
      return destination.stream;
    };
    Object.defineProperty(MediaDevices.prototype, 'getUserMedia', {
      value: fake,
      configurable: true,
      writable: true,
    });
  });
  const shot = async (name) => {
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${out}${name}.png` });
    console.log(`${out}${name}.png`);
  };

  await page.goto(`${base}#/setup`);
  await page.getByText('Dark', { exact: true }).click();
  await page.goto(`${base}#/report`);
  await page.locator('#import-file').setInputFiles({
    name: 'sample-log.json',
    mimeType: 'application/json',
    buffer: readFileSync(new URL('../examples/sample-log.json', import.meta.url)),
  });
  await page.getByText(/Imported 14 entries/).waitFor();

  // A quiet baseline at a low gain, then an entry at a higher one.
  await page.evaluate(() => (window.__gain = 0.05));
  await page.goto(`${base}#/setup`);
  await page.reload();
  await page.evaluate(() => (window.__gain = 0.05));
  await page.getByLabel('Where the phone is').fill('Bedroom');
  await page.getByRole('button', { name: /Record 30 s of the quiet room/ }).click();
  await page.locator('#baselines .card').nth(1).waitFor({ timeout: 45000 });

  await page.goto(base);
  await shot('log');
  await page.evaluate(() => (window.__gain = 1));
  await page.getByRole('button', { name: /^Start/ }).click();
  await page.locator('#mic-banner').waitFor();
  await page.waitForTimeout(9000);
  await shot('logging');
  await page.getByRole('button', { name: /^Stop/ }).click();
  await page.waitForURL(/#\/entry\//);
  await page.getByText('Construction', { exact: true }).click();
  await page.getByLabel('Where you were').fill('Bedroom');
  await page.getByLabel('Where you were').blur();
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot('entry');
  await page.goto(`${base}#/entries`);
  await shot('entries');
  await page.goto(`${base}#/report`);
  await page.getByLabel('From').fill('2026-03-01');
  await page.getByLabel('To', { exact: true }).fill('2026-03-31');
  await page.getByLabel('To', { exact: true }).blur();
  await page.locator('#report-frame .report').waitFor();
  await page.locator('#report-frame').scrollIntoViewIfNeeded();
  await shot('report');
  await page.goto(`${base}#/rules`);
  await shot('rules');

  // The printed report, as a page.
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.goto(`${base}#/report`).then(async () => {
      await page.getByLabel('From').fill('2026-03-01');
      await page.getByLabel('To', { exact: true }).fill('2026-03-31');
      await page.getByLabel('To', { exact: true }).blur();
      await page.getByRole('button', { name: 'Download as HTML' }).click();
    }),
  ]);
  const paper = await browser.newPage({
    viewport: { width: 900, height: 1270 },
    deviceScaleFactor: 1.5,
  });
  await paper.setContent(readFileSync(await download.path(), 'utf8'));
  await paper.screenshot({ path: `${out}report-page.png` });
  console.log(`${out}report-page.png`);
  await browser.close();
} finally {
  server.kill();
}
