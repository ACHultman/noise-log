import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { type StdioServerHandle, serveStdio } from '@modelcontextprotocol/server/stdio';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { packArchive } from '../../src/core/archive.ts';
import { type Archive, parseArchive } from '../../src/core/model.ts';
import { vancouver } from '../../src/core/rules/vancouver.ts';
import { SERVER_VERSION, createServer } from '../../src/mcp/server.ts';

const ERAS = [
  { era: '2026-07-28', mode: { pin: '2026-07-28' }, negotiated: '2026-07-28' },
  { era: 'the 2025 handshake', mode: 'legacy', negotiated: '2025-11-25' },
] as const;

interface ToolResult {
  isError?: boolean;
  content: { type: string; text?: string }[];
  structuredContent?: Record<string, unknown>;
}
const call = async (
  client: Client,
  name: string,
  args: Record<string, unknown> = {},
): Promise<ToolResult> => (await client.callTool({ name, arguments: args })) as ToolResult;
const textOf = (r: ToolResult): string => r.content.map((b) => b.text ?? '').join('\n');

const SAMPLE = fileURLToPath(new URL('../../examples/sample-log.json', import.meta.url));
const BIN = fileURLToPath(new URL('../../dist-mcp/mcp/index.js', import.meta.url));
const clock = new Date('2026-04-02T17:00:00Z');

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'noise-log-mcp-'));
});
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe.each(ERAS)('the server over $era', ({ mode, negotiated }) => {
  let client: Client;
  let handle: StdioServerHandle;

  async function connect(file: string | undefined): Promise<void> {
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    handle = serveStdio(() => createServer({ file, now: () => clock }), { transport: serverSide });
    client = new Client({ name: 'test', version: '0' }, { versionNegotiation: { mode } });
    await client.connect(clientSide);
  }
  beforeEach(() => connect(SAMPLE));
  afterEach(async () => {
    await client.close();
    await handle.close();
  });

  it('says who it is and that it only reads', () => {
    expect(client.getNegotiatedProtocolVersion()).toBe(negotiated);
    expect(client.getServerVersion()).toMatchObject({
      name: 'noise-log-mcp',
      version: SERVER_VERSION,
    });
    expect(client.getInstructions()).toMatch(/read-only/);
    expect(client.getInstructions()).toMatch(/not legal advice/);
  });

  it('lists four tools, every one read-only, closed-world and strict', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual([
      'summarize_log',
      'list_incidents',
      'complaint_facts',
      'get_rules',
    ]);
    for (const tool of tools) {
      expect(tool.title).toBeTruthy();
      expect(tool.description).toMatch(/Use it/);
      expect(tool.inputSchema).toMatchObject({ type: 'object', additionalProperties: false });
      expect(tool.outputSchema).toMatchObject({ type: 'object' });
      expect(tool.annotations).toMatchObject({ readOnlyHint: true, openWorldHint: false });
    }
  });

  it('summarizes the whole log, and a period of it', async () => {
    const all = await call(client, 'summarize_log');
    expect(all.isError).toBeFalsy();
    expect(all.structuredContent).toMatchObject({
      from: '2026-03-02',
      to: '2026-03-28',
      entries: 14,
      measured: 12,
      from_memory: 2,
      days_with_entries: 13,
      jurisdiction: 'City of Vancouver',
    });
    const week = await call(client, 'summarize_log', { from: '2026-03-02', to: '2026-03-08' });
    expect(week.structuredContent).toMatchObject({
      entries: 6,
      days_in_period: 7,
      construction_entries: 5,
      construction_entries_outside_permitted_hours: 5,
    });
    expect(textOf(week)).toMatch(/Entries: 6, on 5 of those days/);
  });

  it('answers "how many after 10 p.m. in March"', async () => {
    const late = await call(client, 'list_incidents', {
      from: '2026-03-01',
      to: '2026-03-31',
      began_from: '22:00',
      began_before: '07:00',
    });
    const out = late.structuredContent as {
      total: number;
      incidents: { start: string; category: string; began_in_night_hours: boolean }[];
    };
    // Six early-morning construction entries, three late music entries and the patio at 01:10.
    expect(out.total).toBe(10);
    expect(out.incidents.every((i) => i.began_in_night_hours)).toBe(true);
    const evening = await call(client, 'list_incidents', {
      from: '2026-03-01',
      to: '2026-03-31',
      began_from: '22:00',
      began_before: '23:59',
    });
    expect((evening.structuredContent as { total: number }).total).toBe(3);
    expect(textOf(evening)).toMatch(/3 entries match/);
  });

  it('filters by kind, weekday, length and night hours, and applies the limit after counting', async () => {
    const music = await call(client, 'list_incidents', { category: 'music', min_minutes: 60 });
    expect((music.structuredContent as { total: number }).total).toBe(2);
    const weekend = await call(client, 'list_incidents', { weekdays: ['saturday', 'sunday'] });
    expect(
      (weekend.structuredContent as { incidents: { date: string }[] }).incidents.map((i) => i.date),
    ).toEqual(['2026-03-07', '2026-03-08', '2026-03-14', '2026-03-21', '2026-03-28']);
    // 08:40 on a Saturday is day; 09:15 on a Sunday is still night under the by-law.
    const night = await call(client, 'list_incidents', {
      weekdays: ['saturday', 'sunday'],
      night_hours_only: true,
    });
    expect(
      (night.structuredContent as { incidents: { date: string }[] }).incidents.map((i) => i.date),
    ).toEqual(['2026-03-08', '2026-03-14', '2026-03-21']);
    const limited = await call(client, 'list_incidents', { limit: 2 });
    expect(limited.structuredContent).toMatchObject({ total: 14, returned: 2 });
  });

  it('reports levels as relative, with their cautions, and never as sound pressure', async () => {
    const all = await call(client, 'list_incidents');
    const incidents = (
      all.structuredContent as {
        incidents: {
          level: string;
          cautions: string[];
          how_logged: string;
          low_frequency: boolean | null;
        }[];
      }
    ).incidents;
    expect(incidents[0]?.level).toBe('Average +18 dB, maximum +31 dB re quiet baseline');
    expect(incidents.find((i) => i.how_logged === 'from-memory')?.level).toBe('Not measured');
    expect(incidents.filter((i) => i.low_frequency === true)).toHaveLength(3);
    expect(incidents.some((i) => i.cautions.includes('processing on'))).toBe(true);
    expect(JSON.stringify(all)).not.toMatch(/dB\(A\)|dBFS|dB SPL/);
  });

  it('gives a letter its facts, its limits and its sources', async () => {
    const facts = await call(client, 'complaint_facts', { from: '2026-03-01', to: '2026-03-31' });
    const out = facts.structuredContent as {
      facts: string[];
      method_and_limits: string[];
      rules: { id: string; quote: string; source: { url: string } }[];
      not_legal_advice: string;
    };
    expect(out.facts[0]).toBe('Period: 2026-03-01 to 2026-03-31 (31 days).');
    expect(out.facts.join(' ')).toMatch(/11 of 14 entries began in the night hours/);
    expect(out.method_and_limits.join(' ')).toMatch(/A phone is not a sound level meter/);
    expect(out.rules.map((r) => r.id).sort()).toEqual([
      'van-approved-meter',
      'van-construction-hours',
      'van-daytime',
      'van-holiday',
    ]);
    expect(out.rules.every((r) => r.source.url.startsWith('https://'))).toBe(true);
    expect(out.not_legal_advice).toBe('This is information, not legal advice.');
    expect(textOf(facts)).not.toMatch(/\b(violat|illegal|unlawful|offender)/i);
  });

  it('looks up rules by topic, with what could not be verified', async () => {
    const tenancy = await call(client, 'get_rules', { topic: 'tenancy' });
    const out = tenancy.structuredContent as {
      rules: { id: string }[];
      not_verified: string[];
      recording_uncertain: string[];
    };
    expect(out.rules.map((r) => r.id)).toEqual([
      'bc-rta-28',
      'bc-rtb-gl6-threshold',
      'bc-rtb-gl6-landlord',
      'bc-rtb-document',
    ]);
    expect(out.not_verified.length).toBeGreaterThan(3);
    expect(out.recording_uncertain).toEqual([]);
    const recording = await call(client, 'get_rules', { topic: 'recording' });
    expect(
      (recording.structuredContent as { recording_uncertain: string[] }).recording_uncertain.length,
    ).toBeGreaterThan(3);
    expect(
      ((await call(client, 'get_rules')).structuredContent as { rules: unknown[] }).rules,
    ).toHaveLength(40);
  });

  it('refuses bad arguments in words the model can act on', async () => {
    const notADate = await call(client, 'summarize_log', { from: '2026-02-30' });
    expect(notADate.isError).toBe(true);
    expect(textOf(notADate)).toMatch(/"2026-02-30" is not a real date/);
    const backwards = await call(client, 'summarize_log', { from: '2026-03-31', to: '2026-03-01' });
    expect(textOf(backwards)).toMatch(/is after to/);
    for (const args of [
      { from: 'March' },
      { began_from: '10pm' },
      { category: 'neighbours' },
      { limit: 0 },
      { surprise: true },
    ]) {
      const result = await call(client, 'list_incidents', args).catch((error: unknown) => ({
        isError: true,
        content: [{ type: 'text', text: String(error) }],
      }));
      expect(result.isError, JSON.stringify(args)).toBe(true);
    }
  });

  it('offers the letter prompt, which tells the model not to accuse', async () => {
    const { prompts } = await client.listPrompts();
    expect(prompts.map((p) => p.name)).toEqual(['draft-complaint-letter']);
    const prompt = await client.getPrompt({ name: 'draft-complaint-letter' });
    expect(JSON.stringify(prompt.messages)).toMatch(/Do not accuse anyone/);
  });

  it('explains itself when no file, a missing file or a wrong file is configured', async () => {
    await client.close();
    await handle.close();
    await connect(undefined);
    expect(textOf(await call(client, 'summarize_log'))).toMatch(
      /No log file is configured.*--file/,
    );
    // Rules do not need a log.
    expect((await call(client, 'get_rules', { topic: 'strata' })).isError).toBeFalsy();
    await client.close();
    await handle.close();
    await connect(join(dir, 'nothing-here.zip'));
    expect(textOf(await call(client, 'list_incidents'))).toMatch(/There is no file at/);
    await client.close();
    await handle.close();
    const other = join(dir, 'other.json');
    writeFileSync(other, '{"format":"something-else"}');
    await connect(other);
    const wrong = await call(client, 'complaint_facts');
    expect(wrong.isError).toBe(true);
    expect(textOf(wrong)).toMatch(
      /could not be read as a noise-log backup: This is not a noise-log export/,
    );
  });

  it('reads the ZIP backup the app writes, and picks up a new export without a restart', async () => {
    await client.close();
    await handle.close();
    const archive: Archive = parseArchive(JSON.parse(readFileSync(SAMPLE, 'utf8')));
    const zip = join(dir, `backup-${negotiated}.zip`);
    writeFileSync(zip, packArchive(archive, [], vancouver, clock));
    await connect(zip);
    expect((await call(client, 'summarize_log')).structuredContent).toMatchObject({ entries: 14 });
    writeFileSync(
      zip,
      packArchive({ ...archive, incidents: archive.incidents.slice(0, 3) }, [], vancouver, clock),
    );
    expect((await call(client, 'summarize_log')).structuredContent).toMatchObject({ entries: 3 });
  });

  it('leaves the log file exactly as it found it', async () => {
    const copy = join(dir, `untouched-${negotiated}.json`);
    copyFileSync(SAMPLE, copy);
    const before = { bytes: readFileSync(copy), mtime: statSync(copy).mtimeMs };
    await client.close();
    await handle.close();
    await connect(copy);
    for (const name of ['summarize_log', 'list_incidents', 'complaint_facts', 'get_rules'])
      await call(client, name);
    expect(readFileSync(copy).equals(before.bytes)).toBe(true);
    expect(statSync(copy).mtimeMs).toBe(before.mtime);
  });
});

describe('the built server', () => {
  const { version } = JSON.parse(
    readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
  ) as { version: string };
  const run = (...args: string[]) =>
    spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8' });

  it('prints its version and its help, and refuses arguments it does not know', () => {
    expect(run('--version')).toMatchObject({ status: 0, stdout: `${version}\n`, stderr: '' });
    expect(run('--help').stdout).toContain('NOISE_LOG_FILE');
    expect(run('--flie', 'x')).toMatchObject({ status: 2, stdout: '' });
    expect(run('--file')).toMatchObject({ status: 2, stdout: '' });
  });

  it.each(ERAS)('serves a real client over a real pipe, $era', async ({ mode, negotiated }) => {
    const client = new Client(
      { name: 'stdio-test', version: '0' },
      { versionNegotiation: { mode } },
    );
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [BIN, '--file', SAMPLE],
        stderr: 'ignore',
      }),
    );
    try {
      expect(client.getNegotiatedProtocolVersion()).toBe(negotiated);
      expect((await client.listTools()).tools).toHaveLength(4);
      expect((await call(client, 'summarize_log')).structuredContent).toMatchObject({
        entries: 14,
      });
    } finally {
      await client.close();
    }
  });

  it('writes only protocol messages to stdout, and exits when stdin closes', async () => {
    const child = spawn(process.execPath, [BIN, '--file', SAMPLE], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk));
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk));
    child.stdin.write(
      `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'raw', version: '0' } } })}\n`,
    );
    await once(child.stdout, 'data');
    child.stdin.end();
    const [code] = (await once(child, 'exit')) as [number | null];
    expect(code).toBe(0);
    for (const text of stdout.split('\n').filter(Boolean))
      expect(JSON.parse(text)).toMatchObject({ jsonrpc: '2.0' });
    expect(stderr).toContain(`noise-log-mcp ${version} on stdio`);
  });
});
