import {
  ALL_OFF,
  expect,
  installFakeMic,
  logFor,
  rowValue,
  setAmplitude,
  test,
} from './helpers.ts';

test.describe('logging an incident', () => {
  test('two taps make a saved, measured entry with the right level', async ({ page }) => {
    await installFakeMic(page, { amplitude: 0.1, settings: ALL_OFF });
    await page.goto('./');
    await expect(page.locator('#mic-banner')).toBeHidden();
    await expect(page.locator('#mic-state')).toHaveText('Microphone off');

    await page.getByRole('button', { name: /^Start/ }).click();
    const banner = page.locator('#mic-banner');
    await expect(banner).toBeVisible();
    await expect(banner).toContainText(
      'Microphone on. Measuring the level only. No audio is being kept.',
    );
    await expect(page.locator('#mic-state')).toHaveText('Microphone ON');
    await expect(page.getByRole('navigation', { name: 'Sections' })).toBeHidden();
    await expect(page.getByRole('timer', { name: 'Elapsed time' })).not.toHaveText('00:00');
    await page.waitForTimeout(5000);

    await page.getByRole('button', { name: /^Stop/ }).click();
    await expect(page).toHaveURL(/#\/entry\//);
    await expect(banner).toBeHidden();
    await expect(page.locator('#mic-state')).toHaveText('Microphone off');

    // What was asked of the browser.
    const asked = await page.evaluate(
      () =>
        (window as unknown as { __mic: { constraints: { audio: Record<string, unknown> } } }).__mic
          .constraints.audio,
    );
    expect(asked).toMatchObject({
      echoCancellation: false,
      autoGainControl: false,
      noiseSuppression: false,
    });
    // The microphone was released.
    expect(
      await page.evaluate(
        () => (window as unknown as { __mic: { liveTracks: number } }).__mic.liveTracks,
      ),
    ).toBe(0);

    // A 1 kHz sine of amplitude 0.1 is -23.0 dBFS on every weighting.
    await page.getByText('Raw figures and capture details').click();
    for (const name of ['LAeq', 'LCeq', 'LZeq']) {
      const value = Number.parseFloat(await rowValue(page, name));
      expect(Math.abs(value + 23.0), `${name} = ${value} dBFS`).toBeLessThan(1.0);
    }
    expect(Math.abs(Number.parseFloat(await rowValue(page, 'LAFmax')) + 23.0)).toBeLessThan(1.0);
    expect(await rowValue(page, 'Samples at full scale')).toBe('0');
    expect(await rowValue(page, 'Automatic gain control')).toBe('off');
    expect(await rowValue(page, 'How')).toContain('microphone on');

    // It is in the list, and it survives a reload.
    await page.goto('./#/entries');
    await page.reload();
    await expect(page.locator('.entry-list a')).toHaveCount(1);
  });

  test('levels are reported against the quiet baseline', async ({ page }) => {
    test.slow();
    // Quiet room: amplitude 0.01 is -43 dBFS. Incident: 0.1 is -23 dBFS. Twenty decibels apart.
    await installFakeMic(page, { amplitude: 0.01, settings: ALL_OFF });
    await page.goto('./#/setup');
    await page.getByLabel('Where the phone is').fill('Bedroom');
    await page.getByLabel('Where the phone is').blur();
    await page.getByRole('button', { name: /Record 30 s of the quiet room/ }).click();
    await expect(page.locator('#mic-banner')).toContainText('Measuring the quiet room');
    await expect(page.locator('#baselines .card')).toHaveCount(1, { timeout: 45_000 });
    await expect(page.locator('#mic-banner')).toBeHidden();

    await page.goto('./');
    await page.getByRole('button', { name: /^Start/ }).click();
    await expect(page.locator('#mic-banner')).toBeVisible();
    await setAmplitude(page, 0.1);
    await expect(page.getByText("dB above the room's quiet baseline")).toBeVisible();
    await page.waitForTimeout(6000);
    const live = await page.locator('.level-now').innerText();
    expect(Math.abs(Number.parseInt(live.replace('+', ''), 10) - 20)).toBeLessThanOrEqual(2);
    await page.getByRole('button', { name: /^Stop/ }).click();
    await expect(page).toHaveURL(/#\/entry\//);
    await expect(page.locator('#level')).toContainText(
      /About (19|20|21) dB above the room's quiet baseline/,
    );
  });

  test('an entry with no baseline is compared with its own quietest moments', async ({ page }) => {
    await installFakeMic(page, { amplitude: 0.01, settings: ALL_OFF });
    await page.goto('./');
    await page.getByRole('button', { name: /^Start/ }).click();
    await expect(page.locator('#mic-banner')).toBeVisible();
    await page.waitForTimeout(4000);
    await setAmplitude(page, 0.3);
    await page.waitForTimeout(6000);
    await page.getByRole('button', { name: /^Stop/ }).click();
    await expect(page.locator('#level')).toContainText('the quietest tenth of the same recording');
    await expect(page.locator('#level')).toContainText('With no quiet baseline');
  });

  test('says so when the browser leaves gain control on', async ({ page }) => {
    await installFakeMic(page, { settings: { ...ALL_OFF, autoGainControl: true } });
    await page.goto('./');
    await page.getByRole('button', { name: /^Start/ }).click();
    await expect(
      page.getByText('The browser is altering the signal even though it was asked not to.'),
    ).toBeVisible();
    await expect(page.locator('.status-list li').first()).toContainText('ON');
    await page.waitForTimeout(2500);
    await page.getByRole('button', { name: /^Stop/ }).click();
    await expect(page.locator('#level')).toContainText('automatic gain control switched on');
  });

  test('says so when the browser reports only echo cancellation, as Safari does', async ({
    page,
  }) => {
    await installFakeMic(page, { settings: { echoCancellation: false, sampleRate: 48000 } });
    await page.goto('./');
    await page.getByRole('button', { name: /^Start/ }).click();
    await expect(page.locator('.status-list li').first()).toContainText('not reported');
    await page.waitForTimeout(2500);
    await page.getByRole('button', { name: /^Stop/ }).click();
    await expect(page.locator('#level')).toContainText('Safari reports only the first');
  });

  test('flags an input that hits full scale', async ({ page }) => {
    await installFakeMic(page, { amplitude: 1.0, settings: ALL_OFF });
    await page.goto('./');
    await page.getByRole('button', { name: /^Start/ }).click();
    await expect(page.getByText('Too loud for the microphone')).toBeVisible();
    await page.waitForTimeout(2500);
    await page.getByRole('button', { name: /^Stop/ }).click();
    await expect(page.locator('#level')).toContainText('reached its maximum');
  });

  test('a refused microphone is explained, and a manual entry still works', async ({ page }) => {
    // The form refuses a start time in the future, and the times below are typed
    // for today. Without a fixed clock this fails on any run before 02:10, which
    // on a UTC runner is every evening in Vancouver.
    await page.clock.setFixedTime(new Date(2026, 5, 15, 12, 0));
    await installFakeMic(page, { reject: 'NotAllowedError' });
    await page.goto('./');
    await page.getByRole('button', { name: /^Start/ }).click();
    await expect(page.getByRole('alert')).toContainText('The microphone was not allowed');
    await expect(page.locator('#mic-banner')).toBeHidden();

    await page.getByRole('link', { name: 'Add an entry from memory' }).click();
    await page.getByLabel('Started', { exact: true }).fill('02:10');
    await page.getByLabel(/^Ended/).fill('03:40');
    await page.getByText('Music or bass').click();
    await page.getByRole('button', { name: 'Save and add details' }).click();
    await expect(page).toHaveURL(/#\/entry\//);
    expect(await rowValue(page, 'How')).toMatch(
      /Written from memory on .* Times are approximate\./,
    );
    expect(await rowValue(page, 'Length')).toBe('1 h 30 min');
    await expect(page.locator('#level')).toHaveCount(0);
  });

  test('details save as they are changed', async ({ page }) => {
    await installFakeMic(page, { settings: ALL_OFF });
    await logFor(page, 2500);
    await page.getByText('Construction', { exact: true }).click();
    await page.getByLabel('Where you were').fill('Bedroom');
    await page.getByLabel('Where it seemed to come from').fill('The site across the lane');
    await page.getByText('Woke me').click();
    await page.getByLabel('Note').fill('Jackhammer, then a truck reversing.');
    await page.getByLabel('Note').blur();
    await expect(page.locator('main').getByText('Saved.', { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByLabel('Where you were')).toHaveValue('Bedroom');
    await expect(page.getByLabel('Note')).toHaveValue('Jackhammer, then a truck reversing.');
    await expect(page.getByRole('radio', { name: 'Construction' })).toBeChecked();
    await expect(page.getByRole('checkbox', { name: 'Woke me' })).toBeChecked();
  });

  test('discarding saves nothing and turns the microphone off', async ({ page }) => {
    await installFakeMic(page, { settings: ALL_OFF });
    await page.goto('./');
    await page.getByRole('button', { name: /^Start/ }).click();
    await expect(page.locator('#mic-banner')).toBeVisible();
    await page.getByRole('button', { name: 'Discard without saving' }).click();
    await page.getByRole('button', { name: 'Discard', exact: true }).click();
    await expect(page.locator('#mic-banner')).toBeHidden();
    expect(
      await page.evaluate(
        () => (window as unknown as { __mic: { liveTracks: number } }).__mic.liveTracks,
      ),
    ).toBe(0);
    await page.goto('./#/entries');
    await expect(page.getByText('Nothing logged yet')).toBeVisible();
  });

  test('the whole thing works from the keyboard', async ({ page, browserName }) => {
    test.skip(
      browserName === 'webkit',
      'Safari does not tab to buttons unless a system setting is on',
    );
    await installFakeMic(page, { settings: ALL_OFF });
    await page.goto('./');
    for (
      let i = 0;
      i < 8 &&
      !(await page
        .getByRole('button', { name: /^Start/ })
        .evaluate((el) => el === document.activeElement));
      i++
    ) {
      await page.keyboard.press('Tab');
    }
    await expect(page.getByRole('button', { name: /^Start/ })).toBeFocused();
    await page.keyboard.press('Enter');
    // Focus lands on Stop, so the second key press ends the entry.
    await expect(page.getByRole('button', { name: /^Stop/ })).toBeFocused();
    await page.waitForTimeout(2000);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#\/entry\//);
  });

  test('leaving the page while logging is refused, so the indicator cannot be hidden', async ({
    page,
  }) => {
    await installFakeMic(page, { settings: ALL_OFF });
    await page.goto('./');
    await page.getByRole('button', { name: /^Start/ }).click();
    await expect(page.locator('#mic-banner')).toBeVisible();
    await page.evaluate(() => {
      location.hash = '#/rules';
    });
    await expect(page.getByRole('heading', { name: 'Logging' })).toBeVisible();
    await expect(page.locator('#mic-banner')).toBeVisible();
    await page.getByRole('button', { name: /^Stop/ }).click();
    await expect(page).toHaveURL(/#\/entry\//);
  });
});
