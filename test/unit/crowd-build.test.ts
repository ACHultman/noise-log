import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  CONSENT,
  CONSENT_AGE,
  CONSENT_BUTTON,
  CONSENT_TITLE,
} from '../../src/app/crowd/consent.ts';
import { crowdSettings } from '../../vite.config.ts';

/**
 * The switch. These tests build the app both ways and read what comes out.
 * "Released" means exactly what the deploy job in ci.yml runs: `vite build`
 * with no NOISE_LOG_CROWD_* variable set.
 */

const root = new URL('../../', import.meta.url).pathname;
const read = (path: string): string => readFileSync(join(root, path), 'utf8');
const scripts = (path: string): Record<string, string | undefined> =>
  (JSON.parse(read(path)) as { scripts: Record<string, string | undefined> }).scripts;

function build(env: Record<string, string>): { dir: string; files: Map<string, string> } {
  const dir = mkdtempSync(join(tmpdir(), 'noise-log-build-'));
  const clean = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith('NOISE_LOG_')),
  );
  execFileSync(
    process.execPath,
    [join(root, 'node_modules/vite/bin/vite.js'), 'build', '--logLevel', 'error'],
    {
      cwd: root,
      env: { ...clean, NOISE_LOG_OUT_DIR: dir, ...env },
      stdio: 'pipe',
    },
  );
  const files = new Map<string, string>();
  const walk = (at: string): void => {
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      const path = join(at, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (/\.(js|html|css|json|webmanifest)$/.test(entry.name))
        files.set(path.slice(dir.length + 1), readFileSync(path, 'utf8'));
    }
  };
  walk(dir);
  return { dir, files };
}

const cspOf = (html: string): string =>
  /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(html)?.[1] ?? '';

describe('the build switch for the shared map', () => {
  let released: ReturnType<typeof build>;
  let switchedOn: ReturnType<typeof build>;
  beforeAll(() => {
    released = build({});
    switchedOn = build({
      NOISE_LOG_CROWD_ORIGIN: 'https://crowd.example',
      NOISE_LOG_CROWD_CONTACT: 'someone@example.org',
    });
  }, 120_000);
  afterAll(() => {
    rmSync(released.dir, { recursive: true, force: true });
    rmSync(switchedOn.dir, { recursive: true, force: true });
  });

  it('released: the policy is the one in index.html, with no origin in it', () => {
    const csp = cspOf(released.files.get('index.html') ?? '');
    expect(csp).toBe(cspOf(read('index.html')));
    expect(csp).toContain("connect-src 'self';");
    expect(csp).not.toMatch(/https?:/);
  });

  it('released: no code that could send an entry is in any file', () => {
    const all = [...released.files.entries()];
    expect(all.length).toBeGreaterThan(4);
    for (const [name, text] of all) {
      for (const absent of [
        '/v1/contributions',
        '/v1/delete',
        '/v1/cells',
        '/v1/status',
        'noise-log-crowd-submission',
        'noise-log-crowd-deletion',
        'noise-log-crowd/v1/pseudonym',
        CONSENT_TITLE,
        CONSENT_BUTTON,
        'workers.dev',
        'crowd.example',
      ])
        expect(text.includes(absent), `${name} contains ${absent}`).toBe(false);
    }
    // The whole app calls fetch in one place: the HEAD for its own build.json that checks the clock (src/app/audio/capture.ts).
    const script = all.filter(([name]) => name.endsWith('.js') && name !== 'sw.js');
    expect(script.flatMap(([, text]) => text.match(/fetch\(/g) ?? [])).toHaveLength(1);
    expect(
      script.flatMap(
        ([, text]) => text.match(/XMLHttpRequest|WebSocket|sendBeacon|EventSource/g) ?? [],
      ),
    ).toEqual([]);
  });

  it('released: the map screen says it is a demo, and its figures are marked synthetic', () => {
    const text = [...released.files.values()].join('\n');
    expect(text).toContain('Demo data. Collection is not switched on.');
    expect(text).toMatch(/synthetic:\s*(!0|true)/);
  });

  it('switched on: the policy gains exactly the configured origin, in connect-src only', () => {
    const csp = cspOf(switchedOn.files.get('index.html') ?? '');
    expect(csp).toBe(
      cspOf(read('index.html')).replace(
        "connect-src 'self';",
        "connect-src 'self' https://crowd.example;",
      ),
    );
    expect(csp.match(/https?:\/\/[^\s;]+/g)).toEqual(['https://crowd.example']);
    const text = [...switchedOn.files.values()].join('\n');
    expect(text).toContain('/v1/contributions');
    expect(text).toContain(CONSENT_AGE);
    // The demo figures are not carried into a build that shows real ones.
    expect(text).not.toContain('Demo data. Collection is not switched on.');
  });

  it('refuses to build with a backend but no contact address, or with anything but a bare https origin', () => {
    expect(crowdSettings({})).toEqual({ origin: '', contact: '' });
    expect(() => crowdSettings({ NOISE_LOG_CROWD_ORIGIN: 'https://crowd.example' })).toThrow(
      /CONTACT/,
    );
    for (const origin of [
      'http://crowd.example',
      'https://crowd.example/',
      'https://crowd.example/api',
      'crowd.example',
      '*',
      'https://*.example',
    ])
      expect(
        () => crowdSettings({ NOISE_LOG_CROWD_ORIGIN: origin, NOISE_LOG_CROWD_CONTACT: 'a@b.ca' }),
        origin,
      ).toThrow();
    expect(
      crowdSettings({
        NOISE_LOG_CROWD_ORIGIN: 'https://crowd.example',
        NOISE_LOG_CROWD_CONTACT: 'a@b.ca',
      }),
    ).toEqual({ origin: 'https://crowd.example', contact: 'a@b.ca' });
  });
});

describe('nothing in the repository switches it on', () => {
  it('no workflow sets the build variables, and the deploy job builds with the plain command', () => {
    for (const name of readdirSync(join(root, '.github/workflows'))) {
      const text = read(`.github/workflows/${name}`);
      expect(text, name).not.toContain('NOISE_LOG_CROWD');
      expect(text, name).not.toMatch(
        /wrangler\s+deploy|wrangler\s+d1\s+create|CLOUDFLARE_API_TOKEN/,
      );
    }
    expect(read('.github/workflows/ci.yml')).toContain('- run: npm run build:web');
    expect(scripts('package.json')['build:web']).toBe('vite build && node scripts/build-sw.mjs');
  });

  it('the backend configuration ships refusing everything, bound to no database', () => {
    const config = read('backend/wrangler.jsonc');
    expect(config).toMatch(/"ACCEPTING":\s*"false"/);
    expect(config).toMatch(/"PILOT_AREAS":\s*""/);
    expect(config).toContain('00000000-0000-0000-0000-000000000000');
    expect(config).not.toMatch(/"account_id"/);
    expect(scripts('backend/package.json')['deploy']).toBeUndefined();
  });

  it('the proposal and the privacy policy quote the consent screen word for word', () => {
    const proposal = read('docs/crowd-map-proposal.md');
    for (const part of CONSENT) {
      expect(proposal, part.heading).toContain(part.body);
    }
    expect(proposal).toContain(CONSENT_AGE);
    expect(proposal).toContain(CONSENT_BUTTON);
  });
});
