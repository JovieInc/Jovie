/**
 * JOV-4400 — remove artificial per-word stream sleep.
 *
 * `executeChatTurn` must not call `smoothStream({ delayInMs: … })`. Copy-floor
 * repair stays. Progressive deltas still flow through the #14540 leak-guard /
 * WHATWG SSE boundary without an artificial delay transform.
 */

import type { UIMessage } from 'ai';
import { describe, expect, it, vi } from 'vitest';

import { executeChatTurn } from '@/lib/chat/run';
import type { ArtistContext } from '@/lib/chat/types';

const smoothStreamMock = vi.hoisted(() => {
  const sentinelTransform = vi.fn();
  return {
    sentinelTransform,
    mock: vi.fn(() => sentinelTransform),
  };
});

vi.mock('ai', async () => {
  const actual = await vi.importActual<typeof import('ai')>('ai');
  return {
    ...actual,
    smoothStream: smoothStreamMock.mock,
    streamText: vi.fn(opts => ({
      __mocked: true,
      __opts: opts,
    })),
  };
});

vi.mock('@ai-sdk/gateway', () => ({
  createGateway: vi.fn(() =>
    vi.fn((modelId: string) => ({ __model: modelId }))
  ),
  gateway: vi.fn(),
}));

const baseArtistContext: ArtistContext = {
  displayName: 'Aurora',
  username: 'aurora',
  bio: null,
  genres: ['indie'],
  spotifyFollowers: 500,
  spotifyPopularity: 22,
  spotifyUrl: null,
  appleMusicUrl: null,
  profileViews: 100,
  hasSocialLinks: true,
  hasMusicLinks: true,
  tippingStats: {
    tipClicks: 0,
    tipsSubmitted: 0,
    totalReceivedCents: 0,
    monthReceivedCents: 0,
  },
};

const paidPlanLimits = {
  booleans: { aiCanUseTools: true },
  limits: { aiWeeklyMessageLimit: 500 },
} as unknown as Parameters<typeof executeChatTurn>[0]['planLimits'];

function userMessage(text: string, id = 'm1'): UIMessage {
  return {
    id,
    role: 'user',
    parts: [{ type: 'text', text }],
  } as UIMessage;
}

describe('executeChatTurn — no artificial stream sleep (JOV-4400)', () => {
  const baseInput = {
    artistContext: baseArtistContext,
    releases: [],
    resolvedProfileId: 'profile-1',
    resolvedConversationId: 'conv-1',
    userId: 'user-1',
    userPlan: 'free',
    insightsEnabled: false,
    forceLightModel: false,
    tools: {},
    signal: new AbortController().signal,
    requestId: 'req-1',
  };

  it('does not register smoothStream / delayInMs pacing', async () => {
    await executeChatTurn({
      ...baseInput,
      uiMessages: [userMessage('hello')],
      planLimits: paidPlanLimits,
    });

    expect(smoothStreamMock.mock).not.toHaveBeenCalled();
  });

  it('keeps only the copy-floor repair as experimental_transform', async () => {
    const turn = await executeChatTurn({
      ...baseInput,
      uiMessages: [userMessage('hello')],
      planLimits: paidPlanLimits,
    });

    const opts = (
      turn.streamResult as unknown as {
        __opts: { experimental_transform?: unknown };
      }
    ).__opts;
    expect(Array.isArray(opts.experimental_transform)).toBe(true);
    const transforms = opts.experimental_transform as unknown[];
    expect(transforms).toHaveLength(1);
    expect(typeof transforms[0]).toBe('function');
    expect(transforms[0]).not.toBe(smoothStreamMock.sentinelTransform);
  });

  it('bursty stream without delay transform still yields WHATWG SSE text', async () => {
    const actual = await vi.importActual<typeof import('ai')>('ai');
    const { createStaticTextLanguageModel } = await import(
      '@/lib/chat/prompt-disclosure-guard'
    );
    const { wrapStreamTextResult } = await import('@/lib/eval/leak-guard');
    const { copyFloorRepairTransform } = await import(
      '@/lib/chat/copy-floor-repair'
    );

    // Deterministic initially bursty content: long chunk + punctuation.
    const burst =
      'Onward—fast. Tool-ready path stays progressive without artificial sleep.';

    const result = actual.streamText({
      model: createStaticTextLanguageModel(burst) as never,
      prompt: 'hi',
      experimental_transform: [copyFloorRepairTransform()],
    });
    const wrapped = wrapStreamTextResult(result, { source: 'streamText' });

    const response = wrapped.toUIMessageStreamResponse();
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    const body = await response.text();
    // Copy floor rewrites dashes; assert progressive content survived.
    expect(body).toMatch(/Onward/);
    expect(body).toMatch(/progressive|fast/i);
  });
});
