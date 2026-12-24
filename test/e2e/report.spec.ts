import { readFileSync } from 'node:fs';

import type { Page } from '@playwright/test';

import { unpackArchive } from '../../src/core/archive.ts';
import { parseCsv } from '../../src/core/csv.ts';
import { unzip } from '../../src/core/zip.ts';
import { CLIP_BYTES, sampleBackup } from './data.ts';
import { expect, test } from './helpers.ts';

async function importSample(page: Page): Promise<Awaited<ReturnType<typeof sampleBackup>>> {
  const sample = await sampleBackup();
  const { zip } = sample;
  await page.goto('./#/report');
  await page
    .locator('#import-file')
    .setInputFiles({ name: 'backup.zip', mimeType: 'application/zip', buffer: zip });
  await expect(page.getByText('Imported 4 entries and 1 clips.')).toBeVisible();
  return sample;
}

/** The bytes of every stored clip, read straight from IndexedDB. */
async function storedClips(page: Page): Promise<number[][]> {
  return page.evaluate(
    () =>
      new Promise<number[][]>((resolve) => {
        const open = indexedDB.open('noise-log');
        open.onsuccess = () => {
          const all = open.result.transaction('clips', 'readonly').objectStore('clips').getAll();
          all.onsuccess = () => {
            resolve(
              (all.result as { data: ArrayBuffer }[]).map((c) =>
                Array.from(new Uint8Array(c.data)),
              ),
            );
          };
        };
      }),
  );
}

async function showMarch(page: Page): Promise<void> {
  await page.getByLabel('From').fill('2026-03-01');
  await page.getByLabel('To', { exact: true }).fill('2026-03-31');
  await page.getByLabel('To', { exact: true }).blur();
}

test.describe('report, export and backup', () => {
  test('a backup imports into real storage and the report says what the log says', async ({
    page,
  }) => {
    await importSample(page);
    await showMarch(page);
    const report = page.locator('#report-frame .report');
    await expect(report.getByRole('heading', { name: 'Noise log' })).toBeVisible();
    await expect(report).toContainText('2026-03-01 to 2026-03-31');
    await expect(report).toContainText('A. Tenant');
    await expect(report).toContainText('A phone is not a sound level meter');
    await expect(report).toContainText('4 (3 measured, 1 from memory)');
    await expect(report.locator('table.entries tbody tr')).toHaveCount(4);
    await expect(report).toContainText('Average +18 dB, maximum +31 dB re quiet baseline');
    await expect(report).toContainText('low-frequency (C minus A 16 dB)');
    await expect(report).toContainText('[processing on');
    await expect(report).toContainText('City of Vancouver Noise Control By-law No. 6555');
    await expect(report).toContainText('This is information, not legal advice.');
    await expect(report.locator('svg.chart')).toBeVisible();
    // What the user typed is text, not markup.
    await expect(report).toContainText('<b>Drilling</b> & "banging"');
    await expect(report.locator('b')).toHaveCount(0);
    // The clip is listed, not embedded.
    await expect(report.locator('table.clips tbody tr')).toHaveCount(1);
    await expect(report.locator('audio')).toHaveCount(0);

    // The entry's audio survived the trip through IndexedDB.
    await page.goto('./#/entries');
    await page.locator('.entry-list a').last().click();
    expect(await page.locator('#clip-card audio').getAttribute('src')).toMatch(/^blob:/);
    expect(await storedClips(page)).toEqual([Array.from(CLIP_BYTES)]);
  });

  test('HTML, CSV and backup downloads are complete and re-import identically', async ({
    page,
    browser,
  }) => {
    const { incidents } = await importSample(page);
    await showMarch(page);

    const [html] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download as HTML' }).click(),
    ]);
    expect(html.suggestedFilename()).toBe('noise-log-report-2026-03-01_to_2026-03-31.html');
    const htmlText = readFileSync(await html.path(), 'utf8');
    expect(htmlText).toMatch(/^<!doctype html>/);
    expect(htmlText).toContain('<style>');
    expect(htmlText).toContain('.report .chart-bar');
    expect(htmlText).not.toMatch(/<script|<link/);
    expect(htmlText).toContain('Average +18 dB, maximum +31 dB re quiet baseline');

    const [csvFile] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download as CSV' }).click(),
    ]);
    const rows = parseCsv(readFileSync(await csvFile.path(), 'utf8').replace(/^\uFEFF/, ''));
    expect(rows).toHaveLength(5);
    expect(rows[0]?.[0]).toBe('id');
    expect(rows.slice(1).map((r) => r[0])).toEqual(incidents.map((i) => i.id));

    const [backup] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download a backup' }).click(),
    ]);
    expect(backup.suggestedFilename()).toMatch(/^noise-log-backup-\d{4}-\d{2}-\d{2}\.zip$/);
    const zipBytes = new Uint8Array(readFileSync(await backup.path()));
    expect(unzip(zipBytes).map((e) => e.name)).toEqual([
      'README.txt',
      'noise-log.json',
      'incidents.csv',
      'clips/2026-03-02_060200_clip-000.m4a',
    ]);
    const unpacked = await unpackArchive(zipBytes);
    // Through IndexedDB and back out: the same entries, field for field.
    expect(unpacked.archive.incidents).toEqual(incidents);
    expect(Array.from(unpacked.clips[0]?.data ?? [])).toEqual(Array.from(CLIP_BYTES));
    await expect(page.getByText('Backup made: 4 entries, 1 clips.')).toBeVisible();

    // A second device: a fresh profile, importing the file the first one made.
    const other = await browser.newContext();
    const second = await other.newPage();
    await second.goto('./#/report');
    await second.locator('#import-file').setInputFiles({
      name: backup.suggestedFilename(),
      mimeType: 'application/zip',
      buffer: Buffer.from(zipBytes),
    });
    await expect(second.getByText('Imported 4 entries and 1 clips.')).toBeVisible();
    await second.goto('./#/entries');
    await expect(second.locator('.entry-list a')).toHaveCount(4);
    await other.close();
  });

  test('a damaged or foreign file is refused with a reason, and nothing is changed', async ({
    page,
  }) => {
    await importSample(page);
    await page.locator('#import-file').setInputFiles({
      name: 'photo.zip',
      mimeType: 'application/zip',
      buffer: Buffer.from('this is not a zip file at all, just text'),
    });
    await expect(page.getByRole('alert')).toContainText('neither a ZIP nor JSON');
    await page.locator('#import-file').setInputFiles({
      name: 'other.json',
      mimeType: 'application/json',
      buffer: Buffer.from('{"format":"something"}'),
    });
    await expect(page.getByRole('alert')).toContainText('This is not a noise-log export');
    const { zip } = await sampleBackup();
    const broken = Buffer.from(zip);
    const at = broken.indexOf(Buffer.from(CLIP_BYTES.slice(0, 16)));
    broken[at + 5] = (broken[at + 5] as number) ^ 0xff;
    await page
      .locator('#import-file')
      .setInputFiles({ name: 'broken.zip', mimeType: 'application/zip', buffer: broken });
    await expect(page.getByRole('alert')).toContainText('damaged');
    await page.goto('./#/entries');
    await expect(page.locator('.entry-list a')).toHaveCount(4);
  });

  test('printing shows the report and nothing else', async ({ page }) => {
    await importSample(page);
    await showMarch(page);
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('#report-frame .report')).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Sections' })).toBeHidden();
    await expect(page.getByRole('button', { name: 'Print or save as PDF' })).toBeHidden();
  });

  test('the contribution preview shows coarse records and nothing personal', async ({ page }) => {
    await importSample(page);
    await page.goto('./#/share');
    await expect(page.getByText('Nothing is shared.')).toBeVisible();
    await page.getByLabel('Area').selectOption('Mount Pleasant');
    await expect(page.locator('#share-preview')).toContainText('4 records');
    const [file] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Save these records to a file' }).click(),
    ]);
    const text = readFileSync(await file.path(), 'utf8');
    const set = JSON.parse(text) as {
      format: string;
      version: number;
      records: Record<string, unknown>[];
    };
    expect(set.format).toBe('noise-log-contribution');
    expect(set.version).toBe(1);
    expect(set.records).toHaveLength(4);
    expect(set.records.every((r) => (r['area'] as { id: string }).id === 'Mount Pleasant')).toBe(
      true,
    );
    for (const secret of [
      'Jackhammer',
      'Tenant',
      'Example St',
      'lane',
      'Bedroom',
      'inc-',
      'clip-',
      'Drilling',
      '06:02',
    ]) {
      expect(text, secret).not.toContain(secret);
    }
  });

  test('deleting a clip keeps the entry; deleting everything empties the device', async ({
    page,
  }) => {
    await importSample(page);
    await page.goto('./#/entries');
    await page.locator('.entry-list a').last().click();
    await page.getByRole('button', { name: 'Delete clip' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete clip' }).click();
    await expect(page.locator('#clip-card')).toContainText('Clip deleted.');
    await page.reload();
    await expect(page.locator('#clip-card')).toHaveCount(0);
    await expect(page.locator('#level')).toBeVisible();

    await page.goto('./#/setup');
    await page.getByRole('button', { name: 'Delete everything' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete everything' }).click();
    await expect(page).toHaveURL(/#\/$/);
    await page.goto('./#/entries');
    await expect(page.getByText('Nothing logged yet')).toBeVisible();
    const left = await page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          const open = indexedDB.open('noise-log');
          open.onsuccess = () => {
            const t = open.result.transaction(['incidents', 'clips', 'baselines'], 'readonly');
            let n = 0;
            for (const s of ['incidents', 'clips', 'baselines']) {
              const c = t.objectStore(s).count();
              c.onsuccess = () => (n += c.result);
            }
            t.oncomplete = () => {
              resolve(n);
            };
          };
        }),
    );
    expect(left).toBe(0);
  });
});
