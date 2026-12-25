import { tool, type UIMessage } from 'ai';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetCreditBreakers } from '@/lib/ai/credit-failover';
import { chatToolSchema } from '@/lib/chat/strict-schema';
import type { RateLimitResult } from '@/lib/rate-limit/types';

vi.mock('server-only', () => ({}));

const refund = vi.hoisted(() => vi.fn());
vi.mock('@/lib/rate-limit/limiters', () => ({
  aiChatWeeklyPlanAwareLimiter: { refund },
}));

const { createWeeklyMessageRefund } = await import(
  '@/lib/chat/weekly-message-refund'
);
const { executeChatTurn } = await import('@/lib/chat/run');

const charge: RateLimitResult = {
  success: true,
  limit: 50,
  remaining: 49,
  reset: new Date(Date.now() + 86_400_000),
  backend: 'redis',
};
const usage = { inputTokens: { total: 1 }, outputTokens: { total: 1 } };

const jsonError = (status: number, message: string, type: string) =>
  Response.json({ error: { message, type } }, { status });
const budgetRefusal = () =>
  jsonError(402, 'Project budget exceeded.', 'quota_for_entity_exceeded');
const creditRefusal = () =>
  jsonError(
    402,
    'A positive credit balance is required.',
    'insufficient_funds'
  );
const rateLimited = () =>
  jsonError(429, 'Too many requests', 'rate_limit_exceeded');

function stream(...parts: unknown[]) {
  return new Response(
    parts.map(part => `data: ${JSON.stringify(part)}\n\n`).join(''),
    { headers: { 'content-type': 'text/event-stream' } }
  );
}
const text = [
  { type: 'text-start', id: 't1' },
  { type: 'text-delta', id: 't1', delta: 'Start with a date. ' },
  { type: 'text-end', id: 't1' },
];
const toolCall = {
  type: 'tool-call',
  toolCallId: 'c1',
  toolName: 'lookup',
  input: '{}',
};
const finish = (reason: 'stop' | 'tool-calls') => ({
  type: 'finish',
  finishReason: { unified: reason, raw: reason },
  usage,
});

/** Runs a real chat turn against a fake gateway that answers call N. */
async function runTurn(
  respond: (call: number, url: string, body: string) => Response,
  onError = createWeeklyMessageRefund('user_1', 'trial', charge)
) {
  let call = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url, init) => respond(++call, String(url), String(init?.body)))
  );
  const { streamResult } = await executeChatTurn({
    uiMessages: [
      {
        id: 'm1',
        role: 'user',
        parts: [{ type: 'text', text: 'How should I plan my next rollout?' }],
      } as UIMessage,
    ],
    artistContext: {
      displayName: 'Aurora',
      username: 'aurora',
      bio: null,
      genres: [],
      spotifyFollowers: 1,
      spotifyPopularity: 1,
      spotifyUrl: null,
      appleMusicUrl: null,
      profileViews: 1,
      hasSocialLinks: false,
      hasMusicLinks: false,
      tippingStats: {
        tipClicks: 0,
        tipsSubmitted: 0,
        totalReceivedCents: 0,
        monthReceivedCents: 0,
      },
    },
    releases: [],
    resolvedProfileId: null,
    resolvedConversationId: 'c1',
    userId: 'user_1',
    userPlan: 'trial',
    planLimits: {
      booleans: { aiCanUseTools: true },
      limits: { aiWeeklyMessageLimit: 50 },
    },
    insightsEnabled: false,
    forceLightModel: false,
    tools: {
      lookup: tool({
        description: 'Look something up',
        inputSchema: chatToolSchema({}),
        execute: async () => ({ ok: true }),
      }),
    },
    signal: new AbortController().signal,
    requestId: 'r1',
    onStreamError: onError,
  } as unknown as Parameters<typeof executeChatTurn>[0]);
  return streamResult.toUIMessageStreamResponse().text();
}

describe('weekly message refund', () => {
  beforeEach(() => {
    refund.mockReset().mockResolvedValue(true);
    vi.stubEnv('AI_GATEWAY_API_KEY', 'fake');
    vi.stubEnv('WORKERS_AI_TOKEN', '');
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    resetCreditBreakers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each(['http', 'stream', 'text-start', 'reasoning-start'])(
    'answers tool-enabled chat on Workers AI after a budget refusal at %s',
    async kind => {
      vi.stubEnv('WORKERS_AI_TOKEN', 'fixture');
      vi.stubEnv('WORKERS_AI_BASE_URL', 'https://workers.invalid/v1');
      const calls: string[] = [];
      const response = await runTurn((call, url, body) => {
        calls.push(url);
        if (call === 1) {
          const error = {
            name: 'GatewayBudgetExceededError',
            message: 'API key budget exceeded',
          };
          if (kind === 'http')
            return jsonError(402, error.message, 'quota_for_entity_exceeded');
          return stream(
            { type: 'stream-start', warnings: [] },
            ...(kind === 'stream' ? [] : [{ type: kind, id: 'empty' }]),
            { type: 'error', error }
          );
        }
        expect(JSON.parse(body).tools).toContainEqual(
          expect.objectContaining({
            function: expect.objectContaining({ name: 'lookup' }),
          })
        );
        return stream({
          id: 'backup',
          model: 'backup',
          created: 1,
          choices: [
            {
              index: 0,
              delta: { role: 'assistant', content: 'Start with a date.' },
              finish_reason: 'stop',
            },
          ],
        });
      });
      expect(calls).toHaveLength(2);
      expect(calls[1]).toContain('workers.invalid');
      expect(response).toContain('Start with a date.');
      expect(refund).not.toHaveBeenCalled();
    },
    30000
  );

  it.each([
    ['a spending limit', budgetRefusal],
    ['used-up credit', creditRefusal],
    ['a rate limit', rateLimited],
  ])(
    'returns one message when %s refuses before any reply',
    async (_, no) => {
      await runTurn(no);
      expect(refund).toHaveBeenCalledTimes(1);
      expect(refund).toHaveBeenCalledWith('user_1', 'trial', charge);
    },
    30_000
  );

  it('counts a reply that stopped partway', async () => {
    await runTurn(call =>
      call === 1
        ? stream(...text, toolCall, finish('tool-calls'))
        : budgetRefusal()
    );
    expect(refund).not.toHaveBeenCalled();
  }, 30_000);

  it('counts an action that ran before the refusal, with no text', async () => {
    await runTurn(call =>
      call === 1 ? stream(toolCall, finish('tool-calls')) : budgetRefusal()
    );
    expect(refund).not.toHaveBeenCalled();
  }, 30_000);

  it('counts a normal reply', async () => {
    await runTurn(() => stream(...text, finish('stop')));
    expect(refund).not.toHaveBeenCalled();
  }, 30_000);

  it('returns a message at most once per turn', async () => {
    const giveBack = createWeeklyMessageRefund('user_1', 'trial', charge);
    const error = Object.assign(new Error('Project budget exceeded.'), {
      name: 'GatewayBudgetExceededError',
    });
    await Promise.all([
      giveBack(error, { replyStarted: false }),
      giveBack(error, { replyStarted: false }),
    ]);
    await giveBack(error, { replyStarted: false });
    expect(refund).toHaveBeenCalledTimes(1);
  });

  it('counts a stopped or dropped request, and any other failure', async () => {
    for (const error of [
      new DOMException('Aborted', 'AbortError'),
      Object.assign(new Error('reset'), { code: 'ECONNRESET' }),
      new Error('Bad prompt'),
    ]) {
      await createWeeklyMessageRefund(
        'user_1',
        'trial',
        charge
      )(error, {
        replyStarted: false,
      });
    }
    expect(refund).not.toHaveBeenCalled();
  });

  it('returns nothing when the turn took no weekly message', async () => {
    await runTurn(
      budgetRefusal,
      createWeeklyMessageRefund('user_1', 'trial', null)
    );
    expect(refund).not.toHaveBeenCalled();
  }, 30_000);
});
