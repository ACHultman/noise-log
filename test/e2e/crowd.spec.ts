import AxeBuilder from '@axe-core/playwright';
import { type Page, type Request, expect, test } from '@playwright/test';

import { VANCOUVER_LOCAL_AREAS } from '../../src/core/contribution.ts';
import { CELLS_FORMAT, type CellsDocument } from '../../src/core/crowd/aggregate.ts';
import {
  RECORD_KEYS,
  SUBMISSION_KEYS,
  parseDeletion,
  parseSubmission,
  type Deletion,
  type Submission,
} from '../../src/core/crowd/record.ts';
import {
  CONSENT,
  CONSENT_AGE,
  CONSENT_BUTTON,
  CONSENT_TITLE,
} from '../../src/app/crowd/consent.ts';
import { sampleBackup } from './data.ts';

/**
 * These tests run the app built WITH a backend origin, which the released
 * build is not (see the chromium-crowd project in playwright.config.ts).
 * Nothing listens at that origin: the test answers for it inside the browser
 * and writes down every request the page makes to anywhere but itself.
 *
 * What they establish: nothing is requested before consent, only the four
 * documented requests exist, and the two that carry data carry exactly the
 * documented shape, checked by the same parser the backend uses.
 */

const APP = 'http://localhost:47614';
const BACKEND = 'http://localhost:47615';
const PILOT = ['Kitsilano', 'Mount Pleasant'];

interface Seen {
  method: string;
  path: string;
  search: string;
  headers: Record<string, string>;
  body: string | null;
}

interface Backend {
  seen: Seen[];
  submissions: Submission[];
  deletions: Deletion[];
  /** Requests to any origin that is neither the app nor the backend. Must stay empty. */
  elsewhere: string[];
  problems: string[];
  refuseWith: { status: number; error: string } | null;
  down: boolean;
  cells: unknown;
}

const REAL_CELLS: CellsDocument = {
  format: CELLS_FORMAT,
  version: 1,
  synthetic: false,
  k: 5,
  areaMinimum: 20,
  pilotAreas: ['Kitsilano', 'Mount Pleasant'],
  months: [
    {
      month: '2026-02',
      areas: {
        'Mount Pleasant': {
          contributors: '20-49',
          perContributorWeek: 1.5,
          dayPart: { night: 40, morning: 20, afternoon: null, evening: null },
          dayType: { weekday: 70, weekend: 30 },
          category: {
            construction: 35,
            music: 25,
            voices: null,
            impact: null,
            machinery: null,
            vehicles: null,
            animals: null,
            alarm: null,
            other: null,
          },
          length: { 'under-5-min': 20, '5-to-60-min': 60, 'over-1-h': 20 },
          how: { measured: 80, 'from-memory': 20 },
        },
      },
    },
  ],
};

/** The sample log is from March 2026, so the tests run the page's clock in that month. */
const DURING = new Date('2026-03-20T20:00:00Z');

async function pretendBackend(page: Page, now: Date = DURING): Promise<Backend> {
  await page.clock.setFixedTime(now);
  const state: Backend = {
    seen: [],
    submissions: [],
    deletions: [],
    elsewhere: [],
    problems: [],
    refuseWith: null,
    down: false,
    cells: REAL_CELLS,
  };
  page.on('console', (m) => {
    // A refused or failed request is logged by the browser itself; the tests that cause one expect it.
    if (m.type() === 'error' && !/Failed to load resource|net::ERR_FAILED/.test(m.text()))
      state.problems.push(`console: ${m.text()}`);
  });
  page.on('pageerror', (e) => state.problems.push(`page error: ${e.message}`));
  page.on('request', (request: Request) => {
    const url = request.url();
    if (url.startsWith(APP) || url.startsWith('blob:') || url.startsWith('data:')) return;
    if (!url.startsWith(`${BACKEND}/`)) state.elsewhere.push(url);
  });
  await page.route(`${BACKEND}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const cors = {
      'access-control-allow-origin': APP,
      'access-control-allow-methods': 'POST, OPTIONS',
      'access-control-allow-headers': 'content-type',
    };
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: cors });
      return;
    }
    state.seen.push({
      method: request.method(),
      path: url.pathname,
      search: url.search,
      headers: await request.allHeaders(),
      body: request.postData(),
    });
    if (state.down) {
      await route.abort('connectionrefused');
      return;
    }
    const reply = (status: number, body: unknown): Promise<void> =>
      route.fulfill({
        status,
        headers: cors,
        contentType: 'application/json',
        body: JSON.stringify(body),
      });
    if (url.pathname === '/v1/status') {
      await reply(200, { accepting: true, pilotAreas: PILOT, openMonths: ['2026-03'] });
    } else if (url.pathname === '/v1/cells') {
      await reply(200, state.cells);
    } else if (url.pathname === '/v1/contributions') {
      if (state.refuseWith !== null) {
        await reply(state.refuseWith.status, { error: state.refuseWith.error });
        return;
      }
      const parsed = parseSubmission(JSON.parse(request.postData() ?? 'null'));
      if (!parsed.ok) {
        state.problems.push(`a submission the backend would refuse: ${request.postData() ?? ''}`);
        await reply(400, { error: 'invalid' });
        return;
      }
      state.submissions.push(parsed.value);
      await reply(200, { accepted: parsed.value.records.length, duplicates: 0 });
    } else if (url.pathname === '/v1/delete') {
      const parsed = parseDeletion(JSON.parse(request.postData() ?? 'null'));
      if (!parsed.ok) {
        state.problems.push(`a deletion the backend would refuse: ${request.postData() ?? ''}`);
        await reply(400, { error: 'invalid' });
        return;
      }
      state.deletions.push(parsed.value);
      await reply(200, { deleted: 1 });
    } else {
      state.problems.push(`an undocumented request: ${request.method()} ${url.pathname}`);
      await reply(404, { error: 'not-found' });
    }
  });
  return state;
}

async function importSample(page: Page): Promise<void> {
  const { zip } = await sampleBackup();
  await page.goto('./#/report');
  await page
    .locator('#import-file')
    .setInputFiles({ name: 'backup.zip', mimeType: 'application/zip', buffer: zip });
  await expect(page.getByText('Imported 4 entries')).toBeVisible();
}

async function agree(page: Page): Promise<void> {
  await page.goto('./#/share');
  await page.getByLabel(CONSENT_AGE).check();
  await page.getByRole('button', { name: CONSENT_BUTTON }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Share entries to the map' }),
  ).toBeVisible();
}

/** Everything a submission may never carry, taken from the entries in the sample log. */
const NEVER = [
  'Jackhammer',
  'truck',
  'the site across the lane',
  'woke',
  '2026-03-0',
  '06:02',
  '23:10',
  'T0',
  'Chrome',
  'Android',
  'leq',
  'dB',
  'clip',
  'sha256',
  'loudness',
];

test.describe('the build with a backend: consent, sending, deleting', () => {
  test('the page may connect to itself and the one configured origin, and to nothing else', async ({
    page,
  }) => {
    const backend = await pretendBackend(page);
    await page.goto('./');
    const csp = await page
      .locator('meta[http-equiv="Content-Security-Policy"]')
      .getAttribute('content');
    const directives = (csp ?? '').split(';').map((d) => d.trim());
    expect(directives).toContain(`connect-src 'self' ${BACKEND}`);
    // The backend origin is in connect-src and nowhere else, and no other origin is anywhere.
    expect((csp ?? '').match(/https?:\/\/[^\s;]+/g)).toEqual([BACKEND]);
    expect(directives).toContain("default-src 'none'");
    expect(backend.seen).toEqual([]);
    expect(backend.elsewhere).toEqual([]);
    expect(backend.problems).toEqual([]);
  });

  test('nothing is requested until the person agrees, and the consent screen is the reviewed text', async ({
    page,
  }) => {
    const backend = await pretendBackend(page);
    await importSample(page);
    await page.goto('./#/share');
    await expect(page.getByRole('heading', { level: 1, name: CONSENT_TITLE })).toBeVisible();
    for (const part of CONSENT) {
      await expect(page.getByRole('heading', { level: 2, name: part.heading })).toBeVisible();
      await expect(page.getByText(part.body, { exact: true })).toBeVisible();
    }
    await expect(page.getByRole('link', { name: 'crowd-test@example.org' })).toBeVisible();
    // Not agreed by default, and the button does nothing until the box is ticked.
    await expect(page.getByLabel(CONSENT_AGE)).not.toBeChecked();
    await expect(page.getByRole('button', { name: CONSENT_BUTTON })).toBeDisabled();
    // Visit every other screen too: none of them asks the backend for anything.
    for (const hash of ['#/', '#/entries', '#/report', '#/rules', '#/setup', '#/share']) {
      await page.goto(`./${hash}`);
      await page.waitForTimeout(150);
    }
    expect(backend.seen, 'no request before consent').toEqual([]);

    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(results.violations.map((v) => `${v.id} ${v.nodes[0]?.html ?? ''}`)).toEqual([]);

    await page.getByRole('link', { name: 'No thanks' }).click();
    await expect(page).toHaveURL(/#\/report$/);
    expect(backend.seen, 'declining sends nothing').toEqual([]);
    expect(backend.elsewhere).toEqual([]);
    expect(backend.problems).toEqual([]);
  });

  test('only what is ticked is sent, in the documented shape, and it is what the preview showed', async ({
    page,
  }) => {
    const backend = await pretendBackend(page);
    await importSample(page);
    await agree(page);
    // Agreeing asked the backend what is open, and sent nothing.
    expect(backend.seen.map((s) => `${s.method} ${s.path}`)).toEqual(['GET /v1/status']);

    await page.getByLabel('Your local area').selectOption('Mount Pleasant');
    const boxes = page.locator('#crowd-entries input[type=checkbox]');
    await expect(boxes).toHaveCount(4);
    for (const box of await boxes.all()) await expect(box).not.toBeChecked();
    await expect(page.getByText('Nothing is ticked, so nothing would be sent.')).toBeVisible();
    await expect(page.locator('#crowd-send')).toHaveCount(0);

    await boxes.nth(0).check();
    await boxes.nth(1).check();
    await expect(page.locator('#preview-table tbody tr')).toHaveCount(2);
    await page.getByText('The exact bytes').click();
    const previewed = await page.locator('#crowd-preview pre').allInnerTexts();
    expect(previewed).toHaveLength(1);
    expect(backend.seen.filter((s) => s.method === 'POST')).toEqual([]);

    await page.getByRole('button', { name: 'Send 2 records' }).click();
    await expect(page.getByText(/^2 records sent\./)).toBeVisible();

    const posts = backend.seen.filter((s) => s.method === 'POST');
    expect(posts).toHaveLength(1);
    const post = posts[0];
    if (post === undefined) throw new Error('no post');
    expect(post.path).toBe('/v1/contributions');
    expect(post.search).toBe('');
    // The bytes that left are the bytes that were shown.
    expect(JSON.parse(post.body ?? '')).toEqual(JSON.parse(previewed[0] ?? ''));
    // The documented shape and nothing else: the backend's own parser accepted it, and the keys are exactly these.
    expect(backend.submissions).toHaveLength(1);
    const sent = JSON.parse(post.body ?? '') as Record<string, unknown>;
    expect(Object.keys(sent).sort()).toEqual([...SUBMISSION_KEYS].sort());
    expect(sent['area']).toBe('Mount Pleasant');
    expect(sent['month']).toBe('2026-03');
    const records = sent['records'] as Record<string, unknown>[];
    expect(records).toHaveLength(2);
    for (const record of records)
      expect(Object.keys(record).sort()).toEqual([...RECORD_KEYS].sort());
    for (const never of NEVER)
      expect(post.body, `"${never}" must not be sent`).not.toContain(never);
    // No cookie, no credentials, no referrer, no header of the app's own beyond the content type.
    for (const s of backend.seen) {
      expect(s.search).toBe('');
      expect(Object.keys(s.headers)).not.toContain('cookie');
      expect(Object.keys(s.headers)).not.toContain('authorization');
      expect(Object.keys(s.headers)).not.toContain('referer');
      expect(Object.keys(s.headers).filter((k) => k.startsWith('x-'))).toEqual([]);
    }

    // The device remembers what it sent, and does not offer those entries again.
    await expect(page.locator('#shared-table tbody tr')).toHaveCount(2);
    await expect(page.locator('#crowd-entries input[type=checkbox]')).toHaveCount(2);
    await page.reload();
    await expect(page.locator('#shared-table tbody tr')).toHaveCount(2);

    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(results.violations.map((v) => `${v.id} ${v.nodes[0]?.html ?? ''}`)).toEqual([]);

    expect(backend.elsewhere).toEqual([]);
    expect(backend.problems).toEqual([]);
  });

  test('one record can be deleted, then everything, and the device forgets its secret', async ({
    page,
  }) => {
    const backend = await pretendBackend(page);
    await importSample(page);
    await agree(page);
    await page.getByLabel('Your local area').selectOption('Mount Pleasant');
    const boxes = page.locator('#crowd-entries input[type=checkbox]');
    for (const i of [0, 1, 2]) await boxes.nth(i).check();
    await page.getByRole('button', { name: 'Send 3 records' }).click();
    await expect(page.locator('#shared-table tbody tr')).toHaveCount(3);
    const submission = backend.submissions[0];
    if (submission === undefined) throw new Error('nothing was sent');

    await page
      .locator('#shared-table')
      .getByRole('button', { name: /^Delete the shared record/ })
      .first()
      .click();
    await expect(page.getByText('Deleted from the shared map.')).toBeVisible();
    await expect(page.locator('#shared-table tbody tr')).toHaveCount(2);
    expect(backend.deletions).toHaveLength(1);
    const one = backend.deletions[0]?.items[0];
    expect(one?.pseudonym).toBe(submission.pseudonym);
    expect(one?.rids).toHaveLength(1);
    expect(submission.records.map((r) => r.rid)).toContain(one?.rids?.[0]);
    // The entry it came from can be shared again.
    await expect(page.locator('#crowd-entries input[type=checkbox]')).toHaveCount(2);

    await page.getByRole('button', { name: 'Delete everything I shared, and stop' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete and stop' }).click();
    await expect(page).toHaveURL(/#\/report$/);
    expect(backend.deletions).toHaveLength(2);
    // Leaving deletes by pseudonym alone: everything under it, whatever this device remembers.
    expect(backend.deletions[1]?.items).toEqual([{ pseudonym: submission.pseudonym }]);

    // Asked again from the start, with a new secret: the next pseudonym differs.
    await agree(page);
    await expect(page.getByText('Nothing so far.')).toBeVisible();
    await page.getByLabel('Your local area').selectOption('Mount Pleasant');
    await page.locator('#crowd-entries input[type=checkbox]').first().check();
    await page.getByRole('button', { name: 'Send 1 record' }).click();
    await expect(page.getByText(/^1 record sent\./)).toBeVisible();
    expect(backend.submissions[1]?.pseudonym).not.toBe(submission.pseudonym);
    expect(backend.elsewhere).toEqual([]);
    expect(backend.problems).toEqual([]);
  });

  test('records past the retention date are shown as deleted by now, and leaving asks for nothing', async ({
    page,
  }) => {
    // 90 days after March ends is 29 June; the backend has deleted March's records by 30 June.
    const backend = await pretendBackend(page, new Date('2026-07-01T20:00:00Z'));
    await importSample(page);
    await agree(page);
    await page.getByLabel('Your local area').selectOption('Mount Pleasant');
    await page.locator('#crowd-entries input[type=checkbox]').first().check();
    await page.getByRole('button', { name: 'Send 1 record' }).click();
    await expect(page.locator('#shared-table')).toContainText('Deleted by now');
    await expect(page.locator('#shared-table').getByRole('button')).toHaveCount(0);
    await page.getByRole('button', { name: 'Delete everything I shared, and stop' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete and stop' }).click();
    await expect(page).toHaveURL(/#\/report$/);
    expect(backend.deletions).toEqual([]);
    expect(backend.problems).toEqual([]);
  });

  test('a refusal or an unreachable backend says nothing was sent and records nothing as shared', async ({
    page,
  }) => {
    const backend = await pretendBackend(page);
    await importSample(page);
    await agree(page);
    await page.getByLabel('Your local area').selectOption('Kitsilano');
    backend.refuseWith = { status: 429, error: 'closed-today' };
    await page.locator('#crowd-entries input[type=checkbox]').first().check();
    await page.getByRole('button', { name: 'Send 1 record' }).click();
    await expect(page.locator('#crowd-message')).toContainText(
      'Nothing was sent. Try again tomorrow.',
    );
    await expect(page.getByText('Nothing so far.')).toBeVisible();

    backend.refuseWith = null;
    backend.down = true;
    await page.locator('#crowd-entries input[type=checkbox]').first().check();
    await page.getByRole('button', { name: 'Send 1 record' }).click();
    await expect(page.locator('#crowd-message')).toContainText(
      'Could not reach the shared map. Nothing was sent.',
    );
    await expect(page.getByText('Nothing so far.')).toBeVisible();
    expect(backend.submissions).toEqual([]);
    expect(backend.elsewhere).toEqual([]);
    expect(backend.problems).toEqual([]);
  });

  test('"Delete everything" in Setup withdraws what was shared first, and refuses if it cannot', async ({
    page,
  }) => {
    const backend = await pretendBackend(page);
    await importSample(page);
    await agree(page);
    await page.getByLabel('Your local area').selectOption('Mount Pleasant');
    await page.locator('#crowd-entries input[type=checkbox]').first().check();
    await page.getByRole('button', { name: 'Send 1 record' }).click();
    await expect(page.locator('#shared-table tbody tr')).toHaveCount(1);

    backend.down = true;
    await page.goto('./#/setup');
    await page.getByRole('button', { name: 'Delete everything' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete everything' }).click();
    await expect(
      page.getByText(/Nothing was deleted, because the records you shared/),
    ).toBeVisible();
    await page.goto('./#/entries');
    await expect(page.locator('.entry-list a')).toHaveCount(4);

    backend.down = false;
    await page.goto('./#/setup');
    await page.getByRole('button', { name: 'Delete everything' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete everything' }).click();
    await expect(page).toHaveURL(/#\/$/);
    expect(backend.deletions.at(-1)?.items).toEqual([
      { pseudonym: backend.submissions[0]?.pseudonym },
    ]);
    expect(backend.elsewhere).toEqual([]);
    expect(backend.problems).toEqual([]);
  });

  test('the map reads published totals, shows no demo banner, and does not believe a bad answer', async ({
    page,
  }) => {
    const backend = await pretendBackend(page);
    await page.goto('./#/map');
    await expect(page.getByRole('heading', { name: 'By area, February 2026' })).toBeVisible();
    await expect(page.locator('#demo-banner')).toHaveCount(0);
    await expect(page.locator('.area-list > li')).toHaveCount(VANCOUVER_LOCAL_AREAS.length);
    await expect(page.getByText('Not part of the pilot.')).toHaveCount(20);
    await expect(page.getByText('Not enough contributors to show.')).toHaveCount(1);
    expect(backend.seen.map((s) => `${s.method} ${s.path}${s.search}`)).toEqual(['GET /v1/cells']);
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(results.violations.map((v) => `${v.id} ${v.nodes[0]?.html ?? ''}`)).toEqual([]);

    // A backend claiming to serve invented figures, or figures outside the format, is not shown.
    for (const bad of [
      { ...REAL_CELLS, synthetic: true },
      { ...REAL_CELLS, months: [{ month: '2026-02', areas: { Atlantis: {} } }] },
      '<script>alert(1)</script>',
    ]) {
      backend.cells = bad;
      await page.reload();
      await expect(page.getByText('The shared map could not be read just now.')).toBeVisible();
      await expect(page.locator('.area-list')).toHaveCount(0);
    }
    expect(backend.elsewhere).toEqual([]);
    expect(backend.problems).toEqual([]);
  });
});
