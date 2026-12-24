import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { rmSync } from 'node:fs';

import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { VANCOUVER_LOCAL_AREAS } from '../../src/core/contribution.ts';
import { parseCellsDocument } from '../../src/core/crowd/aggregate.ts';
import { openMonths } from '../../src/core/crowd/record.ts';
import { Device, MIGRATION, ORIGIN, WORKER_OPTIONS, statements } from './harness.ts';

/**
 * The Worker itself, bundled as wrangler bundles it, running in workerd with
 * the real clock. The other test files call the same code directly so they
 * can set the date; this one shows the entry point is wired to it.
 */
describe('the bundled Worker in workerd', () => {
  let mf: Miniflare;
  beforeAll(async () => {
    const options = convertV4MiniflareOptions({
      ...WORKER_OPTIONS,
      scriptPath: new URL('../.tmp/worker.js', import.meta.url).pathname,
      bindings: { ACCEPTING: 'true', PILOT_AREAS: 'Kitsilano', ALLOWED_ORIGIN: ORIGIN },
    });
    // Miniflare removes CF-Connecting-IP from test requests unless told not to.
    for (const worker of options.workers)
      worker.dev = { ...worker.dev, stripCfConnectingIp: false };
    mf = new Miniflare(options);
    const db = await mf.getD1Database('DB');
    for (const statement of statements(MIGRATION)) await db.prepare(statement).run();
  });
  afterAll(() => mf.dispose());

  it('serves status and an empty cells document', async () => {
    const status = (await (
      await mf.dispatchFetch('https://crowd.invalid/v1/status')
    ).json()) as Record<string, unknown>;
    expect(status).toMatchObject({
      accepting: true,
      pilotAreas: ['Kitsilano'],
      openMonths: openMonths(new Date()),
    });
    const cells = await (await mf.dispatchFetch('https://crowd.invalid/v1/cells')).json();
    expect(parseCellsDocument(cells, VANCOUVER_LOCAL_AREAS)).toMatchObject({
      synthetic: false,
      months: [],
    });
  });

  it('answers the browser\u2019s preflight for the site and for nobody else', async () => {
    const response = await mf.dispatchFetch('https://crowd.invalid/v1/contributions', {
      method: 'OPTIONS',
      headers: {
        origin: ORIGIN,
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type',
      },
    });
    expect(response.status).toBe(204);
    expect(response.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    expect(response.headers.get('access-control-allow-methods')).toBe('POST');
    expect(response.headers.get('access-control-allow-headers')).toBe('content-type');
    expect(response.headers.get('access-control-allow-credentials')).toBeNull();
  });

  it('stores a submission, deletes it by its handle, and runs the daily job', async () => {
    const device = new Device();
    const month = openMonths(new Date())[0] as string;
    const submission = await device.submission(month, 'Kitsilano');
    const headers = {
      origin: ORIGIN,
      'content-type': 'application/json',
      'cf-connecting-ip': '203.0.113.5',
    };
    const stored = await mf.dispatchFetch('https://crowd.invalid/v1/contributions', {
      method: 'POST',
      headers,
      body: JSON.stringify(submission),
    });
    expect(await stored.json()).toEqual({ accepted: 1, duplicates: 0 });
    const db = await mf.getD1Database('DB');
    expect(await db.prepare('SELECT count(*) AS n FROM contributions').first()).toEqual({ n: 1 });

    const worker = await mf.getWorker();
    await worker.scheduled({ cron: '17 10 * * *' });
    const cells = parseCellsDocument(
      await (await mf.dispatchFetch('https://crowd.invalid/v1/cells')).json(),
      VANCOUVER_LOCAL_AREAS,
    );
    expect(cells?.months).toEqual([]);

    const deleted = await mf.dispatchFetch('https://crowd.invalid/v1/delete', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        format: 'noise-log-crowd-deletion',
        version: 1,
        items: [{ pseudonym: submission.pseudonym }],
      }),
    });
    expect(await deleted.json()).toEqual({ deleted: 1 });
    expect(await db.prepare('SELECT count(*) AS n FROM contributions').first()).toEqual({ n: 0 });
  });
});

/**
 * `wrangler dev --local` with the configuration exactly as it is checked in:
 * the migration applies, the Worker starts, and it refuses contributions,
 * because that is how it ships.
 */
describe('wrangler dev, as configured', () => {
  const root = new URL('..', import.meta.url).pathname;
  const state = `${root}.tmp/wrangler-state`;
  const wrangler = `${root}node_modules/.bin/wrangler`;
  const env = { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1', NO_COLOR: '1' };
  const PORT = 47616;
  let child: ChildProcess | undefined;

  beforeAll(async () => {
    rmSync(state, { recursive: true, force: true });
    const migrate = spawnSync(
      wrangler,
      ['d1', 'migrations', 'apply', 'noise-log-crowd', '--local', '--persist-to', state],
      { cwd: root, env, encoding: 'utf8' },
    );
    if (migrate.status !== 0)
      throw new Error(`migration failed: ${migrate.stdout}${migrate.stderr}`);
    child = spawn(
      wrangler,
      [
        'dev',
        '--local',
        '--port',
        String(PORT),
        '--ip',
        '127.0.0.1',
        '--persist-to',
        state,
        '--show-interactive-dev-session=false',
      ],
      { cwd: root, env, stdio: 'ignore' },
    );
    for (let attempt = 0; attempt < 120; attempt++) {
      try {
        if ((await fetch(`http://127.0.0.1:${PORT}/v1/status`)).ok) return;
      } catch {
        // not up yet
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    throw new Error('wrangler dev did not start');
  }, 120_000);
  afterAll(() => {
    // Only the process started here, by its handle.
    child?.kill('SIGTERM');
  });

  it('is switched off', async () => {
    const status: unknown = await (await fetch(`http://127.0.0.1:${PORT}/v1/status`)).json();
    expect(status).toMatchObject({ accepting: false, pilotAreas: [] });
    const device = new Device();
    const month = openMonths(new Date())[0] as string;
    const refused = await fetch(`http://127.0.0.1:${PORT}/v1/contributions`, {
      method: 'POST',
      headers: { origin: ORIGIN, 'content-type': 'application/json' },
      body: JSON.stringify(await device.submission(month, 'Kitsilano')),
    });
    expect(refused.status).toBe(503);
    expect(await refused.json()).toEqual({ error: 'not-accepting' });
    const cells = parseCellsDocument(
      await (await fetch(`http://127.0.0.1:${PORT}/v1/cells`)).json(),
      VANCOUVER_LOCAL_AREAS,
    );
    expect(cells).toMatchObject({ synthetic: false, pilotAreas: [], months: [] });
  });
});
