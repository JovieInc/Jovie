import { describe, expect, it } from 'vitest';

import { type CliOutput, runCli } from './cli.js';
import type { FetchImplementation } from './client.js';
import {
  LINK_ERROR_CODES,
  LINK_EXIT_CODES,
  type LinkErrorCode,
  retryWhen,
} from './link.js';
import { handleMcpMessage } from './mcp.js';
import { SKILL_MD } from './skill.js';

const STACK_FRAME = /\n\s+at\s|node:internal/;
const SPOTIFY_TRACK = 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC';

const CREATED = {
  status: 'created',
  code: 'abc23456',
  shortUrl: 'https://jov.ie/l/abc23456',
  pageUrl: 'https://jov.ie/l/abc23456',
  title: 'Take Me Over',
  artist: 'Tim White',
  artworkUrl: null,
  providers: [{ key: 'spotify', label: 'Spotify', url: SPOTIFY_TRACK }],
  claimUrl: 'https://jov.ie/l/abc23456/claim',
  claimed: false,
};

const NEEDS_CHOICE = {
  status: 'needs_choice',
  candidates: [
    {
      id: 'a',
      name: 'Take Me Over',
      artist: 'Tim White',
      url: SPOTIFY_TRACK,
      artworkUrl: null,
    },
    {
      id: 'b',
      name: 'Take Me Over \u001b[31m(Live)',
      artist: null,
      url: null,
      artworkUrl: null,
    },
  ],
};

/** Status and Retry-After the route sends for each code (JOV-16518). */
const ROUTE: Record<LinkErrorCode, { status: number; retryAfter?: string }> = {
  RATE_LIMITED: { status: 429, retryAfter: '30' },
  UNSUPPORTED_INPUT: { status: 400 },
  NOT_FOUND: { status: 404 },
  FEATURE_DISABLED: { status: 503 },
  BUDGET_EXHAUSTED: { status: 503 },
  LIMIT_REACHED: { status: 429, retryAfter: String(3 * 86_400) },
  UPSTREAM_FAILURE: { status: 502 },
};

function output() {
  let value = '';
  const sink: CliOutput = {
    write(chunk: string) {
      value += chunk;
      return true;
    },
  };
  return { sink, read: () => value };
}

type Call = { url: string; init?: RequestInit };

function server(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {}
) {
  const calls: Call[] = [];
  const fetchImpl: FetchImplementation = async (input, init) => {
    calls.push({ url: String(input), init });
    return new Response(
      typeof body === 'string' ? body : JSON.stringify(body),
      { status, headers: { 'Content-Type': 'application/json', ...headers } }
    );
  };
  return { fetchImpl, calls };
}

async function cli(
  argv: string[],
  fetchImpl?: FetchImplementation,
  timeoutMs = 2_000
) {
  const stdout = output();
  const stderr = output();
  const code = await runCli(argv, {
    stdout: stdout.sink,
    stderr: stderr.sink,
    fetchImpl,
    timeoutMs,
    workerToken: '',
  });
  return { code, stdout: stdout.read(), stderr: stderr.read() };
}

function expectOneLineFailure(
  result: Awaited<ReturnType<typeof cli>>,
  code: number
) {
  expect(result.code).toBe(code);
  expect(result.stdout).toBe('');
  expect(result.stderr.trimEnd().split('\n')).toHaveLength(1);
  expect(result.stderr).not.toMatch(STACK_FRAME);
}

describe('jovie link', () => {
  it('prints the short link alone, then the claim link', async () => {
    const api = server(CREATED);
    const result = await cli(['link', SPOTIFY_TRACK], api.fetchImpl);
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout).toBe(
      'https://jov.ie/l/abc23456\nhttps://jov.ie/l/abc23456/claim\n'
    );
    expect(api.calls).toHaveLength(1);
    expect(api.calls[0]?.url).toBe('https://jov.ie/api/links');
    expect(api.calls[0]?.init?.method).toBe('POST');
    expect(JSON.parse(String(api.calls[0]?.init?.body))).toEqual({
      query: SPOTIFY_TRACK,
    });
  });

  it('sends no credentials, even with a worker token in the environment', async () => {
    const api = server(CREATED);
    await runCli(['link', 'USRC17607839'], {
      fetchImpl: api.fetchImpl,
      stdout: output().sink,
      workerToken: 'jwf.secret',
    });
    const headers = api.calls[0]?.init?.headers as Record<string, string>;
    expect(Object.keys(headers).map(name => name.toLowerCase())).toEqual([
      'accept',
      'user-agent',
      'content-type',
    ]);
  });

  it('accepts the link create alias, --kind, and --base-url', async () => {
    const api = server(CREATED);
    const result = await cli(
      [
        'link',
        'create',
        'Tim White',
        '--kind',
        'artist',
        '--base-url',
        'http://127.0.0.1:3000',
      ],
      api.fetchImpl
    );
    expect(result.code).toBe(0);
    expect(api.calls[0]?.url).toBe('http://127.0.0.1:3000/api/links');
    expect(JSON.parse(String(api.calls[0]?.init?.body))).toEqual({
      query: 'Tim White',
      kind: 'artist',
    });
  });

  it('prints one line when an existing link is already claimed', async () => {
    const api = server({
      status: 'existing',
      shortUrl: 'https://jov.ie/tim/take-me-over',
      pageUrl: 'https://jov.ie/tim/take-me-over',
      providers: [],
      claimUrl: null,
      claimed: true,
    });
    const result = await cli(['link', 'USRC17607839'], api.fetchImpl);
    expect(result.code).toBe(0);
    expect(result.stdout).toBe('https://jov.ie/tim/take-me-over\n');
  });

  it('prints the result object as is with --json', async () => {
    const api = server(CREATED);
    const result = await cli(['link', 'USRC17607839', '--json'], api.fetchImpl);
    expect(result.code).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual(CREATED);
  });

  it('lists candidates, exits 3, and never prompts', async () => {
    const api = server(NEEDS_CHOICE);
    const result = await cli(['link', 'Take Me Over'], api.fetchImpl);
    expect(result.code).toBe(3);
    expect(result.stdout).toBe(
      [
        `1. Take Me Over - Tim White - ${SPOTIFY_TRACK}`,
        '2. Take Me Over  [31m(Live) - no URL',
        '',
      ].join('\n')
    );
    expect(result.stdout).not.toMatch(/\u001b/);
    expect(result.stderr).toBe(
      'Several releases match. Run `jovie link <url>` with a candidate URL.\n'
    );

    const json = await cli(['link', 'Take Me Over', '--json'], api.fetchImpl);
    expect(json.code).toBe(3);
    expect(JSON.parse(json.stdout)).toEqual(NEEDS_CHOICE);
  });

  it.each(LINK_ERROR_CODES)(
    'maps %s to one line and its own exit code',
    async code => {
      const route = ROUTE[code];
      const api = server(
        {
          status: code === 'NOT_FOUND' ? 'not_found' : 'error',
          code,
          ...(code === 'LIMIT_REACHED'
            ? { plansUrl: 'https://jov.ie/smart-links#pricing' }
            : {}),
        },
        route.status,
        route.retryAfter ? { 'Retry-After': route.retryAfter } : {}
      );
      const result = await cli(['link', SPOTIFY_TRACK], api.fetchImpl);
      expectOneLineFailure(result, LINK_EXIT_CODES[code]);
      expect(api.calls).toHaveLength(1);

      const json = await cli(['link', SPOTIFY_TRACK, '--json'], api.fetchImpl);
      expect(json.code).toBe(LINK_EXIT_CODES[code]);
      expect(json.stderr).toBe('');
      expect(JSON.parse(json.stdout).error).toMatchObject({
        code: 'REQUEST_FAILED',
        apiCode: code,
        status: route.status,
      });
    }
  );

  it('gives every error code a distinct exit code outside 0-3', () => {
    const codes = Object.values(LINK_EXIT_CODES);
    expect(new Set(codes).size).toBe(LINK_ERROR_CODES.length);
    for (const code of codes) expect(code).toBeGreaterThan(3);
    expect(LINK_EXIT_CODES).toEqual({
      RATE_LIMITED: 10,
      UNSUPPORTED_INPUT: 11,
      NOT_FOUND: 12,
      FEATURE_DISABLED: 13,
      BUDGET_EXHAUSTED: 14,
      LIMIT_REACHED: 15,
      UPSTREAM_FAILURE: 16,
    });
  });

  it('says when to retry from Retry-After', async () => {
    const limited = await cli(
      ['link', SPOTIFY_TRACK],
      server({ status: 'error', code: 'RATE_LIMITED' }, 429, {
        'Retry-After': '30',
      }).fetchImpl
    );
    expect(limited.stderr).toBe('Too many link requests. Retry in 30s.\n');

    const monthly = await cli(
      ['link', SPOTIFY_TRACK],
      server({ status: 'error', code: 'LIMIT_REACHED' }, 429, {
        'Retry-After': String(3 * 86_400),
      }).fetchImpl
    );
    expect(monthly.stderr).toContain('Retry in 3 days.');
    expect(monthly.stderr).not.toMatch(/upgrade|pricing|\$/i);

    const upstream = await cli(
      ['link', SPOTIFY_TRACK],
      server({ status: 'error', code: 'UPSTREAM_FAILURE' }, 502).fetchImpl
    );
    expect(upstream.stderr).toBe(
      'A music catalog did not answer. Retry in a minute.\n'
    );

    const noHeader = await cli(
      ['link', SPOTIFY_TRACK],
      server({ status: 'error', code: 'LIMIT_REACHED' }, 429).fetchImpl
    );
    expect(noHeader.stderr).toContain('Retry next month (UTC).');
  });

  it('formats Retry-After for short and long waits', () => {
    expect(retryWhen(undefined, 'Later.')).toBe('Later.');
    expect(retryWhen(0, 'Later.')).toBe('Retry now.');
    expect(retryWhen(45, 'Later.')).toBe('Retry in 45s.');
    expect(retryWhen(600, 'Later.')).toBe('Retry in 10 minutes.');
    expect(retryWhen(7_200, 'Later.')).toBe('Retry in 2 hours.');
  });

  it('never retries the write, even on 503', async () => {
    const api = server({ status: 'error', code: 'BUDGET_EXHAUSTED' }, 503, {
      'Retry-After': '1',
    });
    const result = await cli(['link', SPOTIFY_TRACK], api.fetchImpl);
    expect(result.code).toBe(LINK_EXIT_CODES.BUDGET_EXHAUSTED);
    expect(api.calls).toHaveLength(1);
  });

  it('maps an error code carried by a 200 body', async () => {
    const result = await cli(
      ['link', SPOTIFY_TRACK],
      server({ status: 'not_found' }).fetchImpl
    );
    expectOneLineFailure(result, LINK_EXIT_CODES.NOT_FOUND);
  });

  it('explains a timeout in one line', async () => {
    const fetchImpl: FetchImplementation = (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () =>
          reject(init.signal?.reason)
        );
      });
    const result = await cli(['link', SPOTIFY_TRACK], fetchImpl, 1_000);
    expectOneLineFailure(result, 17);
    expect(result.stderr).toContain('did not respond within 1s');
  });

  it('explains a network failure in one line', async () => {
    const fetchImpl: FetchImplementation = async () => {
      throw Object.assign(new TypeError('fetch failed'), {
        cause: Object.assign(new Error('getaddrinfo ENOTFOUND jov.ie'), {
          code: 'ENOTFOUND',
        }),
      });
    };
    const result = await cli(['link', SPOTIFY_TRACK], fetchImpl);
    expectOneLineFailure(result, 1);
    expect(result.stderr).toContain('Could not resolve jov.ie');
  });

  it.each([
    ['an HTML 200', '<!doctype html><title>Jovie</title>', 200],
    ['an HTML 502', '<!doctype html><h1>Bad gateway</h1>', 502],
    ['an unknown JSON shape', '{"ok":true}', 200],
    ['a created link without a URL', '{"status":"created"}', 200],
  ])('reports %s in one line', async (_label, body, status) => {
    const result = await cli(
      ['link', SPOTIFY_TRACK],
      server(body, status).fetchImpl
    );
    expectOneLineFailure(result, 1);
  });

  it('rejects bad input before any request', async () => {
    const api = server(CREATED);
    for (const argv of [
      ['link'],
      ['link', 'create'],
      ['link', ''],
      ['link', 'a'.repeat(301)],
      ['link', SPOTIFY_TRACK, '--kind', 'release'],
      ['link', SPOTIFY_TRACK, 'extra'],
      ['link', SPOTIFY_TRACK, '--title', 'x'],
    ]) {
      const result = await cli(argv, api.fetchImpl);
      expect(result.code, JSON.stringify(argv)).toBe(2);
      expect(result.stdout).toBe('');
      expect(result.stderr).not.toContain('a'.repeat(200));
    }
    expect(api.calls).toHaveLength(0);
  });

  it('is documented in --help and the skill', async () => {
    const help = await cli(['link', '--help']);
    expect(help.stdout).toContain('link <query>');
    expect(help.stdout).toContain('3 Choose a candidate URL');
    expect(help.stdout).toContain('16 UPSTREAM_FAILURE');
    expect(SKILL_MD).toContain('jovie link');
    expect(SKILL_MD).toContain('make_link');
  });
});

describe('make_link MCP tool', () => {
  const context = (fetchImpl: FetchImplementation) => ({
    version: '1.0.0',
    baseUrl: 'https://jov.ie',
    fetchImpl,
  });

  async function call(fetchImpl: FetchImplementation, args: unknown) {
    const response = await handleMcpMessage(
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'make_link', arguments: args },
      },
      context(fetchImpl)
    );
    return response?.result as {
      content: Array<{ text: string }>;
      structuredContent?: unknown;
      isError?: boolean;
    };
  }

  it('is listed with the contract annotations and a required query', async () => {
    const response = await handleMcpMessage(
      { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      context(server(CREATED).fetchImpl)
    );
    const tool = (
      response?.result as {
        tools: Array<{
          name: string;
          title: string;
          inputSchema: { required?: string[]; properties: object };
          annotations: Record<string, boolean>;
        }>;
      }
    ).tools.find(entry => entry.name === 'make_link');
    expect(tool?.title).toBe('Make link');
    expect(tool?.inputSchema.required).toEqual(['query']);
    expect(Object.keys(tool?.inputSchema.properties ?? {})).toEqual([
      'query',
      'kind',
    ]);
    expect(tool?.annotations).toEqual({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    });
  });

  it('shares the CLI handler and returns the result object', async () => {
    const api = server(CREATED);
    const result = await call(api.fetchImpl, { query: SPOTIFY_TRACK });
    expect(result.isError).toBeUndefined();
    expect(result.structuredContent).toEqual(CREATED);
    expect(JSON.parse(String(api.calls[0]?.init?.body))).toEqual({
      query: SPOTIFY_TRACK,
    });
  });

  it('returns candidates as a normal result for the agent to choose', async () => {
    const result = await call(server(NEEDS_CHOICE).fetchImpl, {
      query: 'Take Me Over',
    });
    expect(result.isError).toBeUndefined();
    expect(result.structuredContent).toEqual(NEEDS_CHOICE);
  });

  it('returns errors with the stable apiCode and Retry-After', async () => {
    const result = await call(
      server({ status: 'error', code: 'RATE_LIMITED' }, 429, {
        'Retry-After': '30',
      }).fetchImpl,
      { query: SPOTIFY_TRACK }
    );
    expect(result.isError).toBe(true);
    expect(JSON.parse(result.content[0]?.text ?? '').error).toMatchObject({
      apiCode: 'RATE_LIMITED',
      retryAfterSeconds: 30,
      retryable: true,
      message: 'Too many link requests. Retry in 30s.',
    });
  });

  it('rejects arguments outside the contract', async () => {
    const api = server(CREATED);
    for (const args of [
      { query: SPOTIFY_TRACK, kind: 'release' },
      { query: SPOTIFY_TRACK, extra: true },
      {},
    ]) {
      expect((await call(api.fetchImpl, args)).isError).toBe(true);
    }
    expect(api.calls).toHaveLength(0);
  });
});

it.each([['link'], ['music', 'resolve']])(
  '%s validates before fetch and bounds body reads',
  async (...args) => {
    const api = server({});
    const invalid = await cli(
      [...args, 'isrc:GB-ARL-93-0013X', '--json'],
      api.fetchImpl
    );
    expect(invalid.code).toBe(2);
    expect(JSON.parse(invalid.stdout).error.code).toBe('INVALID_INPUT');
    expect(api.calls).toHaveLength(0);
    const stalled = async () => new Response(new ReadableStream());
    const result = await cli([...args, SPOTIFY_TRACK, '--json'], stalled, 50);
    expect(result.code).toBe(17);
    expect(JSON.parse(result.stdout).error.apiCode).toBe('TIMEOUT');
  }
);
