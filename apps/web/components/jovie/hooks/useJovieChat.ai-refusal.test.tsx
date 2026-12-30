import { act, renderHook } from '@testing-library/react';
import type { UIMessage } from 'ai';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CHAT_AI_REFUSED_USER_MESSAGE,
  CHAT_STREAM_FAILED_USER_MESSAGE,
  serializeChatStreamError,
} from '@/lib/ai/gateway-errors';
import { resetComposerDraftStoreForTests } from '@/lib/chat/composer-draft-store';
import {
  applyCacheScope,
  resetCacheIsolationForTests,
} from '@/lib/queries/cache-isolation';
import {
  resetChatTimelineStateCacheForTests,
  useJovieChat,
} from './useJovieChat';

const h = vi.hoisted(() => ({
  send: vi.fn(),
  stop: vi.fn(),
  onError: undefined as undefined | ((error: Error) => void),
  onData: undefined as
    | undefined
    | ((part: { type: string; data: unknown }) => void),
  onFinish: undefined as
    | undefined
    | ((event: {
        message: UIMessage;
        isAbort?: boolean;
        isError?: boolean;
      }) => void),
  fetch: undefined as undefined | typeof globalThis.fetch,
  conversation: undefined as unknown,
}));
vi.mock('ai', async importOriginal => ({
  ...(await importOriginal<typeof import('ai')>()),
  DefaultChatTransport: vi.fn().mockImplementation(function (options: {
    fetch: typeof globalThis.fetch;
  }) {
    h.fetch = options.fetch;
    return {};
  }),
}));
vi.mock('@ai-sdk/react', () => ({
  useChat: (options: {
    onError: typeof h.onError;
    onFinish: typeof h.onFinish;
    onData: typeof h.onData;
  }) => {
    h.onError = options.onError;
    h.onFinish = options.onFinish;
    h.onData = options.onData;
    return { messages: [], sendMessage: h.send, stop: h.stop, status: 'ready' };
  },
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
}));
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));
vi.mock('@tanstack/react-pacer', () => ({
  useAsyncRateLimiter: () => ({
    maybeExecute: vi.fn(),
    getRemainingInWindow: () => 1,
    state: { isExecuting: false },
  }),
}));
vi.mock('@/lib/queries', () => ({
  queryKeys: {
    chat: {
      usage: () => ['usage'],
      conversations: () => ['conversations'],
      conversation: (id: string) => [id],
    },
  },
  useChatConversationQuery: () => ({
    data: h.conversation,
    isLoading: false,
    isError: false,
    error: null,
  }),
}));

const TEXT = 'Plan my release';

function storedTurn(turnErrorCode?: string, content = TEXT) {
  return {
    conversation: { id: 'conv_1', title: 'Plan' },
    messages: [
      {
        id: 'msg_1',
        role: 'user',
        content,
        createdAt: '2026-12-24T00:00:00.000Z',
        turnId: 'turn_1',
        ...(turnErrorCode ? { turnErrorCode } : {}),
      },
    ],
    hasMore: false,
  };
}

/** A page reload drops every module-level cache and mounts the saved chat. */
function reload(conversation: unknown) {
  resetChatTimelineStateCacheForTests();
  resetComposerDraftStoreForTests();
  h.conversation = conversation;
  return renderHook(() =>
    useJovieChat({ profileId: 'p', conversationId: 'conv_1' })
  );
}

describe('signed-in chat when the AI refuses', () => {
  beforeEach(() => {
    resetChatTimelineStateCacheForTests();
    resetComposerDraftStoreForTests();
    resetCacheIsolationForTests();
    applyCacheScope({ userId: 'artist', sessionId: 'session-a', ready: true });
    h.conversation = undefined;
    h.send.mockReset().mockResolvedValue(undefined);
  });

  it.each([
    'API key budget exceeded. Current spend: $20.00, limit: $20.00.',
    'A positive credit balance is required for all requests',
  ])('keeps the message in the text box for: %s', async raw => {
    const { result } = renderHook(() => useJovieChat({ profileId: 'p' }));
    await act(async () => {
      await result.current.submitMessage(TEXT);
    });
    act(() =>
      h.onError?.(new Error(serializeChatStreamError(new Error(raw), 'req_1')))
    );
    expect(result.current.chatError).toMatchObject({
      type: 'server',
      message: CHAT_AI_REFUSED_USER_MESSAGE,
      errorCode: 'AI_UNAVAILABLE',
      requestId: 'req_1',
    });
    expect(result.current.input).toBe(TEXT);
  });

  it('leaves an outage retryable', async () => {
    const { result } = renderHook(() => useJovieChat({ profileId: 'p' }));
    await act(async () => {
      await result.current.submitMessage(TEXT);
    });
    act(() =>
      h.onError?.(
        new Error(serializeChatStreamError(new Error('overloaded'), 'req_1'))
      )
    );
    expect(result.current.chatError?.message).toBe(
      CHAT_STREAM_FAILED_USER_MESSAGE
    );
    expect(result.current.chatError?.errorCode).toBeUndefined();
    expect(result.current.chatError?.failedMessage).toBe(TEXT);
  });

  it('puts the message and notice back after a page reload', () => {
    const { result } = reload(storedTurn('AI_UNAVAILABLE'));
    expect(result.current.input).toBe(TEXT);
    expect(result.current.chatError).toMatchObject({
      message: CHAT_AI_REFUSED_USER_MESSAGE,
      errorCode: 'AI_UNAVAILABLE',
    });
  });

  it.each([
    ['another failure', storedTurn()],
    [
      'an attachment-only turn',
      storedTurn('AI_UNAVAILABLE', '(image attachment)'),
    ],
    [
      'a refusal that was answered later',
      {
        ...storedTurn('AI_UNAVAILABLE'),
        messages: [
          ...storedTurn('AI_UNAVAILABLE').messages,
          {
            id: 'msg_2',
            role: 'assistant',
            content: 'Here is a plan.',
            createdAt: '2026-12-24T00:01:00.000Z',
          },
        ],
      },
    ],
  ])('restores nothing for %s', (_name, conversation) => {
    const { result } = reload(conversation);
    expect(result.current.input).toBe('');
    expect(result.current.chatError).toBeNull();
  });
});
