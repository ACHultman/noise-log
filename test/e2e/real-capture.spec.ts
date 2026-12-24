import { expect, rowValue, test } from './helpers.ts';

/**
 * Chromium only. The real navigator.mediaDevices.getUserMedia, with
 * Chromium's fake capture device playing a WAV file: 1 kHz, amplitude 0.1.
 * This is the one test in which the constraints reach a browser and the
 * browser's own answer comes back through getSettings().
 */
test('real getUserMedia: the constraints are honoured and reported, and the level is right', async ({
  page,
}) => {
  await page.goto('./');
  await page.getByRole('button', { name: /^Start/ }).click();
  await expect(page.locator('#mic-banner')).toBeVisible();
  const tags = (await page.locator('.status-list li').allInnerTexts()).map((t) =>
    t.replace(/\s+/g, ''),
  );
  expect(tags).toEqual(['Automaticgaincontroloff', 'Noisesuppressionoff', 'Echocancellationoff']);
  await page.waitForTimeout(5000);
  await page.getByRole('button', { name: /^Stop/ }).click();
  await expect(page).toHaveURL(/#\/entry\//);
  await page.getByText('Raw figures and capture details').click();
  const leqA = Number.parseFloat(await rowValue(page, 'LAeq'));
  // With processing off the file should come through at its own level, -23.0 dBFS.
  expect(Math.abs(leqA + 23.0), `LAeq = ${leqA} dBFS`).toBeLessThan(1.5);
  expect(await rowValue(page, 'Automatic gain control')).toBe('off');
  expect(await rowValue(page, 'Echo cancellation')).toBe('off');
  expect(await rowValue(page, 'Browser')).toMatch(/^Chrome \d+ on /);
});
