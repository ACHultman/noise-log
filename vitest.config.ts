import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/unit/**/*.test.ts', 'test/mcp/**/*.test.ts'],
    // test/mcp starts the compiled server as a child process, so compile it first.
    globalSetup: ['test/mcp/build.ts'],
    testTimeout: 20_000,
  },
});
