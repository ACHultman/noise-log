import { mkdirSync } from 'node:fs';

import { build } from 'esbuild';

/** Bundle the Worker once, the way wrangler would, for the tests that run it in workerd. */
export default async function setup(): Promise<void> {
  mkdirSync(new URL('../.tmp/', import.meta.url).pathname, { recursive: true });
  await build({
    entryPoints: [new URL('../src/index.ts', import.meta.url).pathname],
    outfile: new URL('../.tmp/worker.js', import.meta.url).pathname,
    bundle: true,
    format: 'esm',
    target: 'es2023',
    conditions: ['workerd', 'worker', 'browser'],
    logLevel: 'silent',
  });
}
