import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

import { defineConfig } from 'vite';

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

export default defineConfig({
  // Relative, so the same build works at a domain root and under /noise-log/ on GitHub Pages.
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(version),
    __COMMIT__: JSON.stringify(commit()),
  },
  build: {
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
