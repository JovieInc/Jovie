import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { main, UsageError } from './cli.ts';
import { renderResult } from './report.ts';
import { officialSourceKind, sourceEvidence } from './source-evidence.ts';
import {
  clip,
  cloudflareFetch,
  exaSearch,
  firecrawlSearch,
  hyperagentDeep,
  parseDeepAnswer,
  parseLast30days,
  perplexityAnswer,
} from './sources-web.ts';
import {
  client,
  fakeFetch,
  type Reply,
  sampleResult,
} from './test-fixtures.ts';

describe('search adapters go through the api-client contract', () => {
  it('exa: date filter for fresh queries and provider-reported cost', async () => {
    const f = fakeFetch(() => ({
      body: {
        costDollars: { total: 0.007 },
        results: [
          {
            url: 'https://e/1',
            title: 'T',
            highlights: ['a', 'b'],
            publishedDate: '2026-10-01',
          },
        ],
      },
    }));
    const out = await exaSearch(client('exa', f.impl), 'q', 'week', 5);
    expect(f.calls[0].url).toBe('https://api.exa.ai/search');
    expect(out.usd).toBe(0.007);
    expect(out.costBasis).toBe('reported');
    expect(f.calls[0].body).toMatchObject({
      contents: { highlights: { maxCharacters: 1200 } },
    });
    expect(out.hits[0]).toMatchObject({
      source: 'exa',
      snippet: 'a … b',
      publishedAt: '2026-10-01',
    });
    expect(
      (f.calls[0].body as { startPublishedDate?: string }).startPublishedDate
    ).toBeDefined();
    await exaSearch(client('exa', f.impl), 'q', 'evergreen');
    expect(
      (f.calls[1].body as { startPublishedDate?: string }).startPublishedDate
    ).toBeUndefined();
  });

  it('firecrawl: time-bounded search, errors surface as failures', async () => {
    const f = fakeFetch(() => ({
      body: {
        success: true,
        data: {
          web: [
            {
              url: 'https://f',
              title: 'F',
              description: '[x](https://y) ![i](z) ## d',
              position: 1,
            },
          ],
        },
      },
    }));
    const out = await firecrawlSearch(
      client('firecrawl', f.impl),
      'q',
      'month'
    );
    expect(f.calls[0].url).toBe('https://api.firecrawl.dev/v2/search');
    expect(out.hits).toHaveLength(1);
    expect(out.hits[0].url).toBe('https://f');
    expect(out.hits[0].snippet).toBe('x d');
    expect(out.hits[0].retrievedAt).toBeDefined();
    const sent = f.calls[0].body as { tbs?: string; sources?: string[] };
    expect(sent.tbs).toBe('qdr:m');
    expect(sent.sources).toEqual(['web']);
    const bad = fakeFetch(() => ({
      status: 402,
      body: { error: 'Insufficient credits' },
    }));
    await expect(
      firecrawlSearch(client('firecrawl', bad.impl), 'q', 'month')
    ).rejects.toThrow();
  });

  it('hyperagent: opens a session, creates one thread, polls to the JSON answer', async () => {
    let polls = 0;
    const f = fakeFetch((_url, init): Reply => {
      const msg = JSON.parse(String(init.body)) as {
        method: string;
        params?: { name: string };
      };
      if (msg.method === 'initialize')
        return {
          body: { jsonrpc: '2.0', id: 1, result: {} },
          headers: { 'mcp-session-id': 'S' },
        };
      if (msg.method === 'notifications/initialized')
        return { status: 202, body: '' };
      const tool = msg.params?.name;
      const payload =
        tool === 'create_thread'
          ? { threadId: 'T1' }
          : polls++ === 0
            ? { isRunning: true }
            : {
                isRunning: false,
                messages: [
                  {
                    role: 'assistant',
                    content:
                      'Here: {"answer":"A [1]","sources":[{"title":"S","url":"https://s","snippet":"x"}]}',
                  },
                ],
              };
      return {
        body: `event: message\ndata: ${JSON.stringify({ result: { content: [{ type: 'text', text: JSON.stringify(payload) }] } })}\n`,
        headers: { 'content-type': 'text/event-stream' },
      };
    });
    const out = await hyperagentDeep(
      client('hyperagent', f.impl),
      'agent',
      'q',
      'week',
      { pollMs: 0, sleep: async () => undefined }
    );
    expect(out).toMatchObject({ threadId: 'T1', answer: 'A [1]' });
    expect(out.hits[0].url).toBe('https://s');
    expect(new Set(f.calls.map(call => call.url))).toEqual(
      new Set(['https://hyperagent.com/api/mcp'])
    );
    expect(
      f.calls.filter(
        c =>
          (c.body as { params?: { name?: string } })?.params?.name ===
          'create_thread'
      )
    ).toHaveLength(1);
    expect(f.calls[2].headers.get('mcp-session-id')).toBe('S');
  });

  it('cloudflare and perplexity call the registered endpoints', async () => {
    const previous = process.env.CLOUDFLARE_ACCOUNT_ID;
    process.env.CLOUDFLARE_ACCOUNT_ID = 'acct';
    try {
      const cloudflare = fakeFetch(() => ({
        body: { result: 'title: T\n\nbody' },
      }));
      const fetched = await cloudflareFetch(
        client('cloudflare', cloudflare.impl),
        'https://page.example'
      );
      expect(cloudflare.calls[0].url).toBe(
        'https://api.cloudflare.com/client/v4/accounts/acct/browser-rendering/markdown'
      );
      expect(fetched.hits[0].url).toBe('https://page.example');
      const perplexity = fakeFetch(() => ({
        body: {
          choices: [{ message: { content: 'answer' } }],
          search_results: [],
          usage: { cost: { total_cost: 0 } },
        },
      }));
      const answered = await perplexityAnswer(
        client('perplexity', perplexity.impl),
        'q'
      );
      expect(perplexity.calls[0].url).toBe(
        'https://api.perplexity.ai/chat/completions'
      );
      expect(answered.answer).toBe('answer');
    } finally {
      if (previous === undefined) delete process.env.CLOUDFLARE_ACCOUNT_ID;
      else process.env.CLOUDFLARE_ACCOUNT_ID = previous;
    }
  });

  it('keeps provider host literals out of the adapter source', () => {
    const source = readFileSync(
      new URL('./sources-web.ts', import.meta.url),
      'utf8'
    );
    expect(source).not.toMatch(
      /api\.exa\.ai|api\.firecrawl\.dev|api\.perplexity\.ai|api\.cloudflare\.com|hyperagent\.com/
    );
  });

  it('parses non-JSON deep answers by harvesting urls', () => {
    const out = parseDeepAnswer('See https://a.dev/x and https://a.dev/x.');
    expect(out.hits.map(h => h.url)).toEqual([
      'https://a.dev/x',
      'https://a.dev/x.',
    ]);
    expect(clip('a\n\n b', 10)).toBe('a b');
  });
});

describe('evidence provenance', () => {
  it('recognizes only exact official hosts and registered documentation paths', () => {
    for (const url of [
      'https://nextjs.org/docs/app',
      'https://docs.stripe.com/api',
      'https://developers.openai.com/codex/hooks',
    ])
      expect(officialSourceKind(url)).toBe('official-documentation');
    for (const url of [
      'https://nextjs.org/blog',
      'https://nextjs.org/docs-spoof',
      'https://nextjs.org.evil.example/docs',
      'https://nextjs.org@evil.example/docs',
      'http://nextjs.org/docs',
      'https://nextjs.org:444/docs',
      'not a url',
    ])
      expect(officialSourceKind(url)).toBeUndefined();
    expect(
      sourceEvidence(
        {
          source: 'exa',
          title: 'Docs',
          url: 'https://nextjs.org/docs',
          snippet: 'API',
        },
        '2026-11-29T12:00:00Z'
      )
    ).toMatchObject({
      sourceKind: 'official-documentation',
      retrievedAt: '2026-11-29T12:00:00Z',
    });
  });
});

describe('last30days versioned export', () => {
  const now = '2026-11-29T12:00:00Z';
  const report = (extra: Record<string, unknown> = {}) => ({
    schema_version: '1.4',
    query: 'recent community feedback',
    generated_at: now,
    window_days: 30,
    source_status: { reddit: 'ok', web: 'ok' },
    results: [
      {
        source: 'reddit',
        title: 'Discussion',
        url: 'https://www.reddit.com/r/example/comments/abc',
        summary: 'Community finding',
        published_at: '2026-11-27',
      },
      {
        source: 'web',
        title: 'Article',
        url: 'https://example.com/article',
        summary: 'Ordinary web result',
      },
    ],
    usage: null,
    ...extra,
  });

  it('parses results/summary, distinguishes social from web, and preserves unknown cost', () => {
    const out = parseLast30days(report(), now);
    expect(out.status).toBe('ok');
    expect(out.hits).toHaveLength(2);
    expect(out.hits[0]).toMatchObject({
      snippet: 'Community finding',
      publishedAt: '2026-11-27',
      retrievedAt: now,
      sourceKind: 'social',
    });
    expect(out.hits[1].sourceKind).toBeUndefined();
    expect(out.usd).toBeUndefined();
    expect(out.costBasis).toBe('unknown');
    expect(out.usage).toBeNull();
  });

  it('preserves partial provider statuses and excludes evidence from failed sources', () => {
    const out = parseLast30days(
      report({
        source_status: { reddit: 'auth-failed', web: 'ok', x: 'rate-limited' },
      }),
      now
    );
    expect(out.status).toBe('partial');
    expect(out.hits.map(hit => hit.source)).toEqual(['last30days:web']);
    expect(out.sourceStatus).toMatchObject({
      reddit: 'auth-failed',
      x: 'rate-limited',
    });
    const missing = parseLast30days(
      report({ source_status: { web: 'ok' } }),
      now
    );
    expect(missing.status).toBe('partial');
    expect(missing.sourceStatus?.reddit).toBe('schema-drift');
    expect(missing.hits.map(hit => hit.source)).toEqual(['last30days:web']);
  });

  it('reports no results accurately and rejects incompatible exports', () => {
    expect(
      parseLast30days(
        report({ results: [], source_status: { reddit: 'no-results' } }),
        now
      ).status
    ).toBe('no-results');
    for (const value of [
      null,
      {},
      report({ schema_version: '2.0' }),
      report({ kind: 'discovery' }),
      report({ generated_at: undefined }),
    ])
      expect(() => parseLast30days(value, now)).toThrow('schema-drift');
    expect(
      parseLast30days(
        {
          ranked_candidates: [
            {
              source: 'reddit',
              url: 'https://www.reddit.com/r/example',
              snippet: 'Old output',
            },
          ],
        },
        now
      ).status
    ).toBe('partial');
  });

  it('retains validated token usage without converting tokens into dollars', () => {
    const usage = {
      calls: 2,
      promptTokens: 100,
      completionTokens: 20,
      totalTokens: 120,
    };
    expect(parseLast30days(report({ usage }), now).usage).toEqual(usage);
    for (const invalid of [
      { ...usage, calls: -1 },
      { ...usage, totalTokens: 9 },
      { ...usage, promptTokens: '100' },
    ])
      expect(parseLast30days(report({ usage: invalid }), now).usage).toBeNull();
    const combined = parseLast30days(
      {
        schema_version: '1.4',
        comparison: true,
        reports: [
          { entity: 'A', report: report({ usage }) },
          { entity: 'B', report: report({ usage }) },
        ],
      },
      now
    );
    expect(combined.usage).toEqual({
      calls: 4,
      promptTokens: 200,
      completionTokens: 40,
      totalTokens: 240,
    });
    expect(combined.status).toBe('ok');
    expect(combined.sourceStatus).toHaveProperty('0:reddit', 'ok');
    expect(combined.hits[0].source).toBe('last30days:0:reddit');
    expect(() =>
      parseLast30days(
        {
          schema_version: '2.0',
          comparison: true,
          reports: [{ report: report() }],
        },
        now
      )
    ).toThrow('schema-drift');
    expect(
      parseLast30days(
        { comparison: true, reports: [{ report: report() }] },
        now
      ).usage
    ).toBeNull();
    expect(() =>
      parseLast30days(
        { comparison: true, reports: [{ report: { comparison: true } }] },
        now
      )
    ).toThrow('schema-drift');
  });
});

describe('rendering', () => {
  it('renders a bounded summary with prior decisions first', () => {
    const text = renderResult(
      sampleResult({
        answer: 'A',
        runs: [
          {
            source: 'exa',
            tier: 2,
            ok: false,
            hits: 0,
            ms: 0,
            usd: 0,
            skipped: 'cap dailyUsd 1',
          },
        ],
      })
    );
    expect(text).toContain('DEGRADED:');
    expect(text).toContain('PRIOR DECISIONS');
    expect(text).toContain('skipped: exa:cap dailyUsd 1');
    expect(renderResult(sampleResult({ hits: [] }))).toContain(
      'No verified external evidence'
    );
  });
});

describe('cli', () => {
  it('prints usage and rejects bad input with a usage error', async () => {
    const out: string[] = [];
    expect(await main([], s => out.push(s))).toBe(64);
    expect(out[0]).toContain('usage: jovie-research');
    await expect(main(['ask'], () => undefined)).rejects.toBeInstanceOf(
      UsageError
    );
    await expect(
      main(['ask', 'q', '--mode', 'huge'], () => undefined)
    ).rejects.toThrow('bad --mode');
    await expect(main(['nope'], () => undefined)).rejects.toThrow(
      'unknown command'
    );
  });
});
