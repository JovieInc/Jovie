import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  values: vi.fn(),
  limit: vi.fn(),
  capture: vi.fn(),
}));
vi.mock('@/lib/db', () => ({
  db: {
    insert: () => ({ values: mocks.values }),
    select: () => ({
      from: () => ({
        where: () => ({ orderBy: () => ({ limit: mocks.limit }) }),
      }),
    }),
  },
}));
vi.mock('@/lib/env-server', () => ({
  env: { BETTER_AUTH_SECRET: 'test-secret' },
}));
vi.mock('@/lib/error-tracking', () => ({ captureError: mocks.capture }));

vi.mock('@/lib/flags/server', () => ({ getAppFlagValue: async () => true }));
vi.mock('@/lib/rate-limit', () => ({
  publicArtistApiLimiter: { limit: async () => ({ success: true }) },
  agentProfileCreateLimiter: { limit: async () => ({ success: true }) },
  agentWriteGlobalLimiter: { limit: async () => ({ success: true }) },
  getClientIP: () => '192.0.2.1',
}));

import { POST as postMcp } from '@/app/api/mcp/route';
import { handleAgentDraftPost } from '@/lib/agent-acquisition/api';
import {
  classifyAgentDemandResult,
  readAgentDemand,
  recordAgentDemand,
} from './agent-demand.server';

beforeEach(() => vi.resetAllMocks());

it('writes receipts and returns an inspectable cluster with flags and derived timings', async () => {
  const request = new Request('https://jov.ie/api/music/mcp', {
    headers: { 'x-vercel-forwarded-for': '192.0.2.1' },
  });
  const startedAt = Date.now();
  for (const tool of ['schedule_release', 'schedule.release']) {
    await recordAgentDemand(
      request,
      'mcp',
      tool,
      {},
      startedAt,
      false,
      'none',
      'unsupported-tool'
    );
  }
  const rows = mocks.values.mock.calls.map(([row]) => row);
  mocks.limit.mockResolvedValueOnce(rows);
  const page = await readAgentDemand(rows[0].key);
  expect(page?.clusters).toMatchObject([
    { independentSources: 1, receiptCount: 2 },
  ]);
  expect(page?.receipts).toHaveLength(2);
  expect(page?.stageEvents).toHaveLength(4);
  expect(page?.timing.n).toBe(2);
  expect(await readAgentDemand('not-a-cursor')).toBeNull();
});

it('reports write failure without passing through the database error', async () => {
  mocks.values.mockRejectedValueOnce(new Error('private value'));
  await recordAgentDemand(
    new Request('https://jov.ie'),
    'mcp',
    'search',
    {},
    Date.now(),
    true,
    'none',
    'no-match'
  );
  expect(mocks.capture).toHaveBeenCalledWith(
    'Agent demand receipt write failed',
    new Error('Demand persistence failed')
  );
});

it.each([
  [{ status: 'no_match' }, 'none'],
  [{ status: 'ambiguous_artist' }, 'partial'],
  [{ status: 'draft_needs_input' }, 'partial'],
  [{ results: [] }, 'none'],
  [{ results: [{ metadata: { identity: 'candidate' } }] }, 'partial'],
  [{ status: 'resolved' }, 'full'],
])('classifies response %j', (response, answer) => {
  expect(classifyAgentDemandResult(response).answer).toBe(answer);
});

it('persists unsupported tool requests at the MCP and REST draft boundaries', async () => {
  const tool = 'release.schedule';
  const args = { note: 'unsaved argument' };
  const request = (body: unknown) =>
    new Request('https://jov.ie/api/agents/drafts', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  const mcp = await postMcp(
    request({
      jsonrpc: '2.0',
      id: 'example',
      method: 'tools/call',
      params: { name: tool, arguments: args },
    })
  );
  const rest = await handleAgentDraftPost(request({ tool, arguments: args }));
  expect(mcp.status).toBe(200);
  expect(rest.status).toBe(400);
  expect(mocks.values.mock.calls.map(([row]) => row.value)).toMatchObject([
    {
      signal: { surface: 'mcp', supported: false, rawRequest: tool },
      result: 'unsupported-tool',
    },
    {
      signal: { surface: 'agent-api', supported: false, rawRequest: tool },
      result: 'unsupported-tool',
    },
  ]);
  expect(JSON.stringify(mocks.values.mock.calls)).not.toContain(args.note);
});
