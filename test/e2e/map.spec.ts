import AxeBuilder from '@axe-core/playwright';

import { VANCOUVER_LOCAL_AREAS } from '../../src/core/contribution.ts';
import { expect, test } from './helpers.ts';

// The fixture in helpers.ts fails every one of these tests if the page asks
// any other origin for anything. The map screen must not.
test.describe('the shared map, as released: a demo', () => {
  test('says it is demo data before anything else and that collection is off', async ({ page }) => {
    await page.goto('./#/map');
    await expect(page.getByRole('heading', { level: 1, name: 'Shared map' })).toBeVisible();
    await expect(page.locator('#demo-banner')).toContainText(
      'Demo data. Collection is not switched on.',
    );
    await expect(page.locator('#demo-banner')).toContainText(
      'Every figure on this screen is invented',
    );
    // The banner comes before every figure.
    const first = await page.evaluate(() => {
      const banner = document.getElementById('demo-banner');
      const list = document.querySelector('.area-list');
      if (banner === null || list === null) return 'missing';
      return (banner.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
        ? 'banner'
        : 'figures';
    });
    expect(first).toBe('banner');
  });

  test('the list is the map: all 22 areas, by name, with words for what is withheld', async ({
    page,
  }) => {
    await page.goto('./#/map');
    const items = page.locator('.area-list > li');
    await expect(items).toHaveCount(22);
    const names = await items.locator('h3').allInnerTexts();
    expect([...names].sort()).toEqual([...VANCOUVER_LOCAL_AREAS].sort());
    // Areas under the minimum say so in words, and say it is not a finding.
    await expect(
      page.getByText('Not enough contributors to show. This says nothing about how quiet').first(),
    ).toBeVisible();
    // Counts are ranges, shares are multiples of 5, and no decibel appears anywhere.
    const text = await page.locator('#map-out').innerText();
    expect(text).toMatch(/\d+ to \d+/);
    expect(text).not.toMatch(/\bdB/);
    const shares = [...text.matchAll(/(\d+)%/g)].map((m) => Number(m[1]));
    expect(shares.length).toBeGreaterThan(20);
    expect(shares.every((s) => s % 5 === 0)).toBe(true);
    // The drawing repeats the list: one shape per area, each with a text alternative.
    await expect(page.locator('.area-map .area-shape')).toHaveCount(22);
    await expect(page.locator('.area-map .area-shape title')).toHaveCount(22);
    await expect(
      page.getByRole('img', { name: /Every figure on it is in the list above/ }),
    ).toBeVisible();
    await expect(page.getByText('Open Government Licence \u2013 Vancouver')).toBeVisible();
  });

  test('another month can be chosen with the keyboard, and details open', async ({ page }) => {
    await page.goto('./#/map');
    const month = page.getByLabel('Month');
    await expect(month).toHaveValue('2026-11');
    await month.selectOption('2026-09');
    await expect(page.getByRole('heading', { name: 'By area, September 2026' })).toBeVisible();
    const details = page.locator('.area-list details').first();
    await details.locator('summary').focus();
    await page.keyboard.press('Enter');
    await expect(details.getByRole('table').first()).toBeVisible();
    await expect(details.locator('caption').first()).toHaveText('Part of the day');
  });

  test('Report links to it, and the record preview still says nothing is shared', async ({
    page,
  }) => {
    await page.goto('./#/report');
    await page.getByRole('link', { name: 'A demo of a shared map, with invented figures' }).click();
    await expect(page).toHaveURL(/#\/map$/);
    await expect(page.locator('#demo-banner')).toBeVisible();
    await page.goto('./#/share');
    await expect(
      page.getByRole('heading', { level: 1, name: 'What a shared record would contain' }),
    ).toBeVisible();
    await expect(page.getByText('Add entries to the shared map')).toHaveCount(0);
  });

  for (const theme of ['dark', 'light'] as const) {
    test(`axe finds nothing, ${theme}`, async ({ page }) => {
      await page.goto('./#/setup');
      await page.getByText(theme === 'dark' ? 'Dark' : 'Light', { exact: true }).click();
      await page.goto('./#/map');
      await expect(page.locator('.area-list > li')).toHaveCount(22);
      await page.locator('.area-list details summary').first().click();
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
        .analyze();
      expect(
        results.violations.map((v) => `${v.id} (${v.nodes.length}) ${v.nodes[0]?.html ?? ''}`),
      ).toEqual([]);
    });
  }
});
