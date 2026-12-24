import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

import { defineConfig, type Plugin } from 'vite';

const version = (
  JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
    version: string;
  }
).version;

function commit(): string {
  if (process.env['GITHUB_SHA'] !== undefined) return process.env['GITHUB_SHA'].slice(0, 12);
  try {
    return execSync('git rev-parse --short=12 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    return 'unknown';
  }
}

/**
 * The shared map is built into the app only when NOISE_LOG_CROWD_ORIGIN names a
 * backend. The released build does not set it: no code that could send an entry
 * is in the bundle, the map screen shows invented figures, and the Content
 * Security Policy stays as index.html has it. test/unit/crowd-build.test.ts
 * builds both ways and checks.
 *
 * Do not set it for a public build before the decisions in
 * docs/crowd-map-proposal.md have been made.
 */
export function crowdSettings(env: Record<string, string | undefined>): {
  origin: string;
  contact: string;
} {
  const origin = env['NOISE_LOG_CROWD_ORIGIN'] ?? '';
  const contact = env['NOISE_LOG_CROWD_CONTACT'] ?? '';
  if (origin === '') return { origin: '', contact: '' };
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    throw new Error('NOISE_LOG_CROWD_ORIGIN is not a URL');
  }
  const local = url.protocol === 'http:' && url.hostname === 'localhost';
  // A Content Security Policy source may hold a wildcard; this one may not.
  if (
    url.origin !== origin ||
    !/^[a-z0-9.-]+$/.test(url.hostname) ||
    (url.protocol !== 'https:' && !local)
  )
    throw new Error(
      'NOISE_LOG_CROWD_ORIGIN must be a bare https origin, such as https://example.org, with no path or trailing slash',
    );
  if (!/^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(contact))
    throw new Error(
      'NOISE_LOG_CROWD_CONTACT must be the email address people can write to about their data',
    );
  return { origin, contact };
}

const crowd = crowdSettings(process.env);

function crowdPolicy(): Plugin {
  return {
    name: 'noise-log-crowd-policy',
    transformIndexHtml(html) {
      if (crowd.origin === '') return html;
      const before = "connect-src 'self';";
      if (!html.includes(before)) throw new Error('index.html has no connect-src to extend');
      // The one addition: the page may also connect to the configured backend, and to nothing else.
      return html.replace(before, `connect-src 'self' ${crowd.origin};`);
    },
  };
}

export default defineConfig({
  plugins: [crowdPolicy()],
  // Relative, so the same build works at a domain root and under /noise-log/ on GitHub Pages.
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(version),
    __COMMIT__: JSON.stringify(commit()),
    __CROWD_ON__: JSON.stringify(crowd.origin !== ''),
    __CROWD_ORIGIN__: JSON.stringify(crowd.origin),
    __CROWD_CONTACT__: JSON.stringify(crowd.contact),
  },
  build: {
    outDir: process.env['NOISE_LOG_OUT_DIR'] ?? 'dist',
    target: 'es2022',
    // The strict CSP forbids inline scripts, which is what the polyfill would be.
    modulePreload: { polyfill: false },
    assetsInlineLimit: 0,
    sourcemap: false,
  },
  worker: { format: 'es' },
  server: { port: 47612, strictPort: true },
  preview: { port: 47613, strictPort: true },
});
