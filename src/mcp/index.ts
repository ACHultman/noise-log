#!/usr/bin/env node
import { resolve } from 'node:path';

import { serveStdio } from '@modelcontextprotocol/server/stdio';

import { SERVER_NAME, SERVER_VERSION, createServer } from './server.ts';

const HELP = `${SERVER_NAME} ${SERVER_VERSION}
A read-only MCP server for one noise log exported from the noise-log app.
It speaks MCP over stdio and is meant to be started by an MCP client, not run by hand.

Usage: ${SERVER_NAME} [--file <path>] [--version | --help]

  --file <path>     The backup .zip from the app's Report screen, or the
                    noise-log.json inside it. Read on every call; never written.

Environment:
  NOISE_LOG_FILE    The same, when --file is not given.

The server reads that one file and nothing else, and makes no network requests.
What your MCP client then does with the answers is up to the client.

https://github.com/ACHultman/noise-log
`;

function main(): void {
  const args = process.argv.slice(2);
  if (args[0] === '--version' || args[0] === '-v') {
    process.stdout.write(`${SERVER_VERSION}\n`);
    return;
  }
  if (args[0] === '--help' || args[0] === '-h') {
    process.stdout.write(HELP);
    return;
  }
  let file = process.env['NOISE_LOG_FILE'];
  if (args[0] === '--file' && args[1] !== undefined && args.length === 2) {
    file = args[1];
  } else if (args.length > 0) {
    process.stderr.write(
      `${SERVER_NAME}: unknown argument ${JSON.stringify(args[0])}. Try --help.\n`,
    );
    process.exitCode = 2;
    return;
  }
  const path = file === undefined || file === '' ? undefined : resolve(file);

  const handle = serveStdio(() => createServer({ file: path }), {
    onerror: (error) => {
      console.error(`${SERVER_NAME}: ${error.message}`);
    },
  });

  console.error(
    `${SERVER_NAME} ${SERVER_VERSION} on stdio, reading ${path ?? '(no file configured)'}`,
  );

  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      void handle.close().finally(() => process.exit(0));
    });
  }
}

try {
  main();
} catch (error) {
  console.error(`${SERVER_NAME}: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
