import { ALL_OFF, expect, installFakeMic, test } from './helpers.ts';

test.describe('audio clips', () => {
  test('no audio is kept unless asked for; a clip can be kept, played and deleted', async ({
    page,
    browserName,
  }) => {
    await installFakeMic(page, { settings: ALL_OFF });
    // Count every MediaRecorder the page makes: there must be none until the button is pressed.
    await page.addInitScript(() => {
      const w = window as unknown as { __recorders: number; MediaRecorder?: typeof MediaRecorder };
      w.__recorders = 0;
      if (w.MediaRecorder === undefined) return;
      const Real = w.MediaRecorder;
      w.MediaRecorder = class extends Real {
        constructor(stream: MediaStream, options?: MediaRecorderOptions) {
          super(stream, options);
          w.__recorders++;
        }
      };
    });
    await page.goto('./');
    await page.getByRole('button', { name: /^Start/ }).click();
    await expect(page.locator('#mic-banner')).toContainText('No audio is being kept.');
    await page.waitForTimeout(1500);
    expect(
      await page.evaluate(() => (window as unknown as { __recorders: number }).__recorders),
    ).toBe(0);

    const clip = page.getByRole('button', { name: /Keep a 30-second audio clip/ });
    test.skip(
      (await clip.count()) === 0,
      `${browserName} here has no MediaRecorder format the app can use`,
    );
    await clip.click();
    await expect(page.locator('#mic-banner')).toContainText('Recording an audio clip');
    await page.waitForTimeout(3000);
    await page.getByRole('button', { name: 'Stop the clip now' }).click();
    await expect(page.locator('#mic-banner')).toContainText('One audio clip has been kept.');
    expect(
      await page.evaluate(() => (window as unknown as { __recorders: number }).__recorders),
    ).toBe(1);
    await page.getByRole('button', { name: /^Stop/ }).click();

    await expect(page.locator('#clip-card audio')).toBeVisible();
    await expect(page.locator('#clip-card')).toContainText('Stored only on this device.');
    const size = await page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          const open = indexedDB.open('noise-log');
          open.onsuccess = () => {
            const all = open.result.transaction('clips', 'readonly').objectStore('clips').getAll();
            all.onsuccess = () => {
              resolve((all.result as { data: ArrayBuffer }[])[0]?.data.byteLength ?? 0);
            };
          };
        }),
    );
    expect(size).toBeGreaterThan(500);

    await page.getByRole('button', { name: 'Delete clip' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete clip' }).click();
    await expect(page.locator('#clip-card')).toContainText('Clip deleted.');
  });

  test('a clip discarded while logging is not saved', async ({ page, browserName }) => {
    await installFakeMic(page, { settings: ALL_OFF });
    await page.goto('./');
    await page.getByRole('button', { name: /^Start/ }).click();
    const clip = page.getByRole('button', { name: /Keep a 30-second audio clip/ });
    await expect(page.locator('#mic-banner')).toBeVisible();
    test.skip(
      (await clip.count()) === 0,
      `${browserName} here has no MediaRecorder format the app can use`,
    );
    await clip.click();
    await page.waitForTimeout(1500);
    await page.getByRole('button', { name: 'Stop the clip now' }).click();
    await page.getByRole('button', { name: 'Discard the clip' }).click();
    await expect(page.getByRole('button', { name: 'Clip discarded' })).toBeDisabled();
    await page.getByRole('button', { name: /^Stop/ }).click();
    await expect(page).toHaveURL(/#\/entry\//);
    await expect(page.locator('#clip-card')).toHaveCount(0);
  });
});
