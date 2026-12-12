import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';

import { type CliOutput, runCli } from './cli.js';
import type { FetchImplementation } from './client.js';

function createOutput() {
  let value = '';
  const output: CliOutput = {
    write(chunk: string) {
      value += chunk;
      return true;
    },
  };
  return { output, read: () => value };
}

const LINK_RESULT = {
  status: 'created',
  code: 'abc23456',
  shortUrl: 'https://jov.ie/l/abc23456',
  pageUrl: 'https://jov.ie/l/abc23456',
  title: 'Take Me Over',
  artist: 'Tim White',
  artworkUrl: null,
  providers: [],
  claimUrl: 'https://jov.ie/l/abc23456/claim',
  claimed: false,
};

function stubFetch() {
  const calls: { url: string; body: unknown }[] = [];
  const fetchImpl: FetchImplementation = async (input, init) => {
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url: String(input), body });
    if (String(input).endsWith('/api/music/mcp')) {
      return new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          id: 'jovie-music-resolve',
          result: {
            structuredContent: {
              match: body.params.arguments.input,
              kind: body.params.arguments.kind,
            },
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify(LINK_RESULT), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  return { fetchImpl, calls };
}

function readLines(value: string): Record<string, unknown>[] {
  return value
    .trim()
    .split('\n')
    .map(line => JSON.parse(line) as Record<string, unknown>);
}

describe('jovie link --batch', () => {
  it('prints one JSON line per input and requests duplicates once', async () => {
    const stdout = createOutput();
    const { fetchImpl, calls } = stubFetch();
    const result = await runCli(['link', '--batch'], {
      stdout: stdout.output,
      stdin: Readable.from('ISRC1\nISRC2\nISRC1\n'),
      fetchImpl,
    });

    expect(result).toBe(0);
    expect(calls).toHaveLength(2);
    const lines = readLines(stdout.read());
    expect(lines.map(line => line.index)).toEqual([0, 1, 2]);
    expect(lines.map(line => line.input)).toEqual(['ISRC1', 'ISRC2', 'ISRC1']);
    expect(lines.every(line => line.ok === true)).toBe(true);
    expect(lines[0]?.result).toEqual(LINK_RESULT);
  });

  it('reads --input from a file', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'jovie-batch-'));
    const file = join(dir, 'links.txt');
    writeFileSync(file, 'ISRC1\nISRC2\n');
    const stdout = createOutput();
    const { fetchImpl, calls } = stubFetch();
    const result = await runCli(['link', '--input', file], {
      stdout: stdout.output,
      fetchImpl,
    });
    expect(result).toBe(0);
    expect(calls).toHaveLength(2);
    expect(readLines(stdout.read())).toHaveLength(2);
  });

  it('reports a failed line without stopping the batch', async () => {
    const stdout = createOutput();
    const fetchImpl: FetchImplementation = async (_input, init) => {
      const body = JSON.parse(String(init?.body));
      if (body.query === 'bad') {
        return new Response(
          JSON.stringify({ status: 'error', code: 'NOT_FOUND' }),
          {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }
        );
      }
      return new Response(JSON.stringify(LINK_RESULT), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };
    const result = await runCli(['link', '--batch'], {
      stdout: stdout.output,
      stdin: Readable.from('bad\ngood\n'),
      fetchImpl,
    });
    expect(result).toBe(1);
    const lines = readLines(stdout.read());
    expect(lines[0]?.ok).toBe(false);
    expect((lines[0]?.error as Record<string, unknown>).apiCode).toBe(
      'NOT_FOUND'
    );
    expect(lines[1]?.ok).toBe(true);
  });

  it('paces a 429 with Retry-After and then succeeds', async () => {
    const stdout = createOutput();
    let calls = 0;
    const fetchImpl: FetchImplementation = async () => {
      calls++;
      if (calls === 1)
        return new Response(JSON.stringify({ error: 'slow' }), {
          status: 429,
          headers: { 'retry-after': '0' },
        });
      return new Response(JSON.stringify(LINK_RESULT), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };
    const result = await runCli(['link', '--batch'], {
      stdout: stdout.output,
      stdin: Readable.from('ISRC1\n'),
      fetchImpl,
    });
    expect(result).toBe(0);
    expect(calls).toBe(2);
    expect(readLines(stdout.read())[0]?.ok).toBe(true);
  });
});

describe('jovie music resolve --batch', () => {
  it('emits the resolved payload per line', async () => {
    const stdout = createOutput();
    const { fetchImpl, calls } = stubFetch();
    const result = await runCli(
      ['music', 'resolve', '--batch', '--kind', 'track'],
      {
        stdout: stdout.output,
        stdin: Readable.from('spotify:one\nyoutube:two\n'),
        fetchImpl,
      }
    );
    expect(result).toBe(0);
    expect(calls).toHaveLength(2);
    const lines = readLines(stdout.read());
    expect(lines[0]?.result).toEqual({ match: 'spotify:one', kind: 'track' });
    expect(lines[1]?.result).toEqual({ match: 'youtube:two', kind: 'track' });
  });
});

describe('batch usage errors', () => {
  it.each(['0x2', '2e0', '2.0', '+2', ' 2', '2\n'])(
    'rejects non-decimal concurrency %j before making calls',
    async concurrency => {
      const stdout = createOutput();
      const stderr = createOutput();
      const { fetchImpl, calls } = stubFetch();
      const result = await runCli(
        ['link', '--batch', `--concurrency=${concurrency}`],
        {
          stdout: stdout.output,
          stderr: stderr.output,
          stdin: Readable.from('a\n'),
          fetchImpl,
        }
      );
      expect(result).toBe(2);
      expect(stderr.read()).toBe('');
      expect(JSON.parse(stdout.read())).toEqual({
        error: {
          code: 'USAGE_ERROR',
          message: 'Invalid `--concurrency`. Pass a whole number from 1 to 8.',
        },
      });
      expect(calls).toEqual([]);
    }
  );

  it('validates all inputs before dispatching or emitting any result', async () => {
    const stdout = createOutput();
    const stderr = createOutput();
    const { fetchImpl, calls } = stubFetch();
    const result = await runCli(['link', '--batch'], {
      stdout: stdout.output,
      stderr: stderr.output,
      stdin: Readable.from(['ISRC1\r\n', '{"input":"truncated']),
      fetchImpl,
    });
    expect(result).toBe(2);
    expect(stderr.read()).toBe('');
    expect(JSON.parse(stdout.read())).toEqual({
      error: {
        code: 'INVALID_INPUT',
        message: expect.stringContaining(
          'Batch input line 2 is not valid JSON.'
        ),
      },
    });
    expect(calls).toEqual([]);
  });

  it.each([
    {
      args: ['link', '--batch', '--input', 'x'],
      message: 'Use `--batch` for stdin or `--input <file>` for a file.',
    },
    {
      args: ['link', '--batch', 'isrc'],
      message: 'Pass inputs through stdin or `--input <file>`.',
    },
    {
      args: ['link', '--batch', '--concurrency', '9'],
      message: 'Pass a whole number from 1 to 8.',
    },
    {
      args: ['link', '--batch', '--concurrency', '0'],
      message: 'Pass a whole number from 1 to 8.',
    },
    {
      args: ['link', 'isrc', '--concurrency', '2'],
      message: '--concurrency is only supported with --batch or --input.',
    },
    {
      args: ['artist', 'get', 'demo', '--batch'],
      message: '--batch is not supported by artist get',
    },
  ])('rejects %j', async ({ args, message }) => {
    const stdout = createOutput();
    const stderr = createOutput();
    const result = await runCli(args, {
      stdout: stdout.output,
      stderr: stderr.output,
      stdin: Readable.from('a\n'),
      fetchImpl: stubFetch().fetchImpl,
    });
    expect(result).toBe(2);
    if (args.includes('--batch')) {
      expect(stderr.read()).toBe('');
      const payload = JSON.parse(stdout.read());
      expect(payload.error.code).toBe('USAGE_ERROR');
      expect(payload.error.message).toContain(message);
    } else {
      expect(stdout.read()).toBe('');
      expect(stderr.read()).toContain(message);
    }
  });

  it('requires at least one input line', async () => {
    const stdout = createOutput();
    const stderr = createOutput();
    const result = await runCli(['link', '--batch'], {
      stdout: stdout.output,
      stderr: stderr.output,
      stdin: Readable.from('\n\n'),
    });
    expect(result).toBe(2);
    expect(stderr.read()).toBe('');
    expect(JSON.parse(stdout.read())).toEqual({
      error: {
        code: 'USAGE_ERROR',
        message: 'Batch input is empty. Provide one value per line.',
      },
    });
  });
});
