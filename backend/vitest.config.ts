import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    globalSetup: ['test/bundle.ts'],
    // Generous: several tests push thousands of requests through a local database, and CI machines are slow.
    testTimeout: 300_000,
    hookTimeout: 180_000,
    // Each file starts its own local D1; keep them from fighting over CPU.
    fileParallelism: false,
  },
});
