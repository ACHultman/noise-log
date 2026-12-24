import AxeBuilder from '@axe-core/playwright';

import { sampleBackup } from './data.ts';
import { ALL_OFF, expect, installFakeMic, test } from './helpers.ts';

test.describe('the app shell', () => {
  test('ships a strict Content Security Policy and a complete manifest', async ({
    page,
    request,
  }) => {
    await page.goto('./');
    const csp = await page
      .locator('meta[http-equiv="Content-Security-Policy"]')
      .getAttribute('content');
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("style-src 'self'");
    expect(csp).toContain("connect-src 'self'");
    expect(csp).not.toMatch(/unsafe-inline|unsafe-eval|https?:|\*/);
    expect(await page.locator('script:not([src])').count()).toBe(0);
    expect(await page.locator('[style]').count()).toBe(0);

    const manifest = (await (await request.get('manifest.webmanifest')).json()) as {
      name: string;
      display: string;
      start_url: string;
      icons: { src: string; sizes: string; purpose: string }[];
    };
    expect(manifest.name).toBe('noise-log');
    expect(manifest.display).toBe('standalone');
    expect(manifest.icons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable')).toBe(
      true,
    );
    for (const icon of manifest.icons)
      expect((await request.get(icon.src)).ok(), icon.src).toBe(true);

    const build = (await (await request.get('build.json')).json()) as {
      name: string;
      version: string;
      commit: string;
    };
    expect(build.name).toBe('noise-log');
    expect(build.version).toMatch(/^\d+\.\d+\.\d+$/);
  });

  test('works with the network gone, once it has been opened', async ({
    page,
    context,
    browserName,
  }) => {
    test.skip(
      browserName === 'webkit' && process.platform === 'linux',
      'Playwright WebKit on Linux does not serve from a service worker when set offline',
    );
    await installFakeMic(page, { settings: ALL_OFF });
    await page.goto('./');
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    // The first load is not controlled; the second is.
    await page.reload();
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByRole('button', { name: /^Start/ })).toBeVisible();
    await page.getByRole('button', { name: /^Start/ }).click();
    await expect(page.locator('#mic-banner')).toBeVisible();
    await page.waitForTimeout(2500);
    await page.getByRole('button', { name: /^Stop/ }).click();
    await expect(page).toHaveURL(/#\/entry\//);
    await page.goto('./#/rules');
    await expect(page.getByRole('heading', { name: 'Rules: City of Vancouver' })).toBeVisible();
    await context.setOffline(false);
  });

  test('the rules screen cites every rule and says once that it is not legal advice', async ({
    page,
  }) => {
    await page.goto('./#/rules');
    await expect(page.getByText('This is information, not legal advice.')).toHaveCount(1);
    const cards = page.locator('main .card[id^="rule-"]');
    expect(await cards.count()).toBeGreaterThan(20);
    for (const card of await cards.all()) {
      await expect(card.locator('blockquote')).not.toBeEmpty();
      await expect(card.getByRole('link', { name: 'Open the source' })).toHaveAttribute(
        'href',
        /^https:\/\//,
      );
      await expect(card.locator('.source')).toContainText(/Read \d{4}-\d{2}-\d{2}/);
    }
    await expect(page.getByRole('heading', { name: 'What is not settled' })).toBeVisible();
  });

  test('the microphone check reports what the browser applied', async ({ page }) => {
    await installFakeMic(page, { settings: { echoCancellation: false, sampleRate: 48000 } });
    await page.goto('./#/setup');
    await page.getByRole('button', { name: /Check the microphone/ }).click();
    await expect(page.locator('#mic-banner')).toContainText('Checking what the browser does');
    await expect(page.locator('#check-result')).toContainText(
      'Safari reports only echo cancellation',
      { timeout: 15_000 },
    );
    await expect(page.locator('#mic-banner')).toBeHidden();
    await expect(page.locator('#check-result').getByRole('row').first()).toContainText(
      'not reported',
    );
  });

  test('the theme can be forced, and is remembered', async ({ page }) => {
    await page.goto('./#/setup');
    await page.getByText('Light', { exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.getByText('Dark', { exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  });
});

test.describe('accessibility', () => {
  const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

  for (const theme of ['dark', 'light'] as const) {
    test(`axe finds nothing on any screen, ${theme}`, async ({ page }) => {
      test.slow();
      await installFakeMic(page, { settings: ALL_OFF });
      const { zip } = await sampleBackup();
      await page.goto('./#/setup');
      await page.getByText(theme === 'dark' ? 'Dark' : 'Light', { exact: true }).click();
      await page.goto('./#/report');
      await page
        .locator('#import-file')
        .setInputFiles({ name: 'backup.zip', mimeType: 'application/zip', buffer: zip });
      await expect(page.getByText('Imported 4 entries')).toBeVisible();

      const check = async (name: string): Promise<void> => {
        const results = await new AxeBuilder({ page }).withTags(TAGS).analyze();
        expect(
          results.violations.map(
            (v) => `${name}: ${v.id} (${v.nodes.length}) ${v.nodes[0]?.html ?? ''}`,
          ),
          name,
        ).toEqual([]);
      };

      await page.getByLabel('From').fill('2026-03-01');
      await page.getByLabel('From').blur();
      await check('report');
      for (const [hash, heading] of [
        ['#/', 'Log a noise'],
        ['#/entries', 'Entries'],
        ['#/new', 'Add an entry from memory'],
        ['#/rules', 'Rules: City of Vancouver'],
        ['#/setup', 'Setup'],
        ['#/share', 'What a shared record would contain'],
      ] as const) {
        await page.goto(`./${hash}`);
        await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible();
        await check(hash);
      }
      await page.goto('./#/entries');
      await page.locator('.entry-list a').last().click();
      await expect(page.locator('#level')).toBeVisible();
      await page.getByText('Raw figures and capture details').click();
      await check('entry');
      await page.getByRole('button', { name: 'Delete this entry' }).click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await check('confirm dialog');
      await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();

      await page.goto('./');
      await page.getByRole('button', { name: /^Start/ }).click();
      await expect(page.locator('#mic-banner')).toBeVisible();
      await page.waitForTimeout(2000);
      await check('logging');
      await page.getByRole('button', { name: /^Stop/ }).click();
      await expect(page).toHaveURL(/#\/entry\//);
    });
  }

  test('touch targets are at least 44 px', async ({ page }) => {
    await page.goto('./');
    for (const hash of ['#/', '#/new', '#/setup', '#/report']) {
      await page.goto(`./${hash}`);
      await page.waitForTimeout(200);
      const small = await page.evaluate(() =>
        [
          ...document.querySelectorAll<HTMLElement>(
            'main button, main a.button, .tabs a, .chips label, main input:not([type=checkbox]):not([type=radio]):not(.sr-only), main select',
          ),
        ]
          .filter((el) => el.offsetParent !== null)
          .map((el) => ({ el: el.outerHTML.slice(0, 80), h: el.getBoundingClientRect().height }))
          .filter((x) => x.h < 44),
      );
      expect(small, hash).toEqual([]);
    }
  });
});
