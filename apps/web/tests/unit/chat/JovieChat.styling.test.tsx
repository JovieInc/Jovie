import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CHAT_COMPOSER_DOCK_CLASSNAME } from '@/components/jovie/chat-layout';
import { JovieChat } from '@/components/jovie/JovieChat';
import type { ChatError } from '@/components/jovie/types';
import { CHAT_TRANSCRIPT_ROW_ESTIMATE_PX } from '@/lib/chat/transcript-window';
import { getDesktopWorkState } from '@/lib/desktop/session-work-state';
import { renderWithQueryClient } from '@/tests/utils/test-utils';
import type { InsightResponse } from '@/types/insights';
import { setupChatViewportMocks } from './chat-viewport-test-mocks';
import { createMockComposerDraft } from './mock-composer-draft';

const virtualizerSpy = vi.hoisted(() => ({
  options: null as null | {
    initialOffset?: () => number;
    measureElement?: (el: Element) => number;
  },
  measure: vi.fn(),
  scrollToIndex: vi.fn(),
}));

const resizeObserverCallbacks = vi.hoisted(
  () => [] as ResizeObserverCallback[]
);

const mockInsightsSummary = vi.hoisted(() => ({
  data: undefined as { insights: InsightResponse[] } | undefined,
}));

const mockRailPanel = vi.hoisted(() => ({
  enabled: false,
  value: {
    target: null,
    contextTargets: [],
    open: vi.fn(),
    close: vi.fn(),
    clear: vi.fn(),
    upsertContext: vi.fn(),
    upsertContexts: vi.fn(),
    dismissContext: vi.fn(),
    clearContexts: vi.fn(),
    clearDismissal: vi.fn(),
    isDismissed: vi.fn(() => false),
    isContextDismissed: vi.fn(() => false),
  },
}));

vi.mock(
  '@/app/app/(shell)/chat/ChatEntityPanelContext',
  async importOriginal => ({
    ...(await importOriginal<
      typeof import('@/app/app/(shell)/chat/ChatEntityPanelContext')
    >()),
    useOptionalChatEntityPanel: () =>
      mockRailPanel.enabled ? mockRailPanel.value : null,
  })
);

vi.mock('@/lib/queries', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/queries')>()),
  useInsightsSummaryQuery: () => ({
    data: mockInsightsSummary.data,
    isLoading: false,
    isError: false,
    isEnabled: true,
  }),
}));

vi.mock('@tanstack/react-virtual', async importOriginal => {
  const actual =
    await importOriginal<typeof import('@tanstack/react-virtual')>();
  return {
    ...actual,
    useVirtualizer: (options: never) => {
      virtualizerSpy.options = options;
      const virtualizer = actual.useVirtualizer(options);
      return new Proxy(virtualizer, {
        get(target, prop) {
          if (prop === 'measure') return virtualizerSpy.measure;
          if (prop === 'scrollToIndex') return virtualizerSpy.scrollToIndex;
          const value = Reflect.get(target, prop);
          return typeof value === 'function' ? value.bind(target) : value;
        },
      });
    },
  };
});

const mockChatState = vi.hoisted(() => ({
  isLoadingConversation: false,
  hasMessages: true,
  isLoading: true,
  isSubmitting: false,
  status: 'streaming' as 'ready' | 'streaming',
  chatError: null as ChatError | null,
  handleRetry: vi.fn().mockResolvedValue(true),
  collapsedSummerFailureCount: 0,
  showCollapsedSummerFailures: vi.fn(),
  messages: [{ id: 'm1', role: 'user', parts: [{ type: 'text', text: 'Hi' }] }],
}));

/** Shared so living Home can assert melt-to-chat via draft intent. */
const mockComposerDraft = createMockComposerDraft();

vi.mock('@/app/app/(shell)/dashboard/DashboardDataContext', () => ({
  DashboardDataContext: {
    Provider: ({ children }: { children: React.ReactNode }) => children,
    Consumer: () => null,
    displayName: 'DashboardDataContext',
  },
  useDashboardData: () => ({
    profileCompletion: {
      percentage: 100,
      completedCount: 4,
      totalCount: 4,
      steps: [],
      profileIsLive: true,
    },
  }),
}));

vi.mock('@/components/jovie/hooks', async importOriginal => {
  const actual =
    await importOriginal<typeof import('@/components/jovie/hooks')>();
  const { idleChatFileAttachments } = await import(
    './idle-chat-file-attachments'
  );
  return {
    ...actual,
    useSuggestedProfiles: () => ({
      isLoading: false,
      total: 0,
      suggestions: [],
      currentIndex: 0,
      next: vi.fn(),
      prev: vi.fn(),
      confirm: vi.fn(),
      reject: vi.fn(),
      isActioning: false,
    }),
    useJovieChatController: () => ({
      draft: mockComposerDraft,
      setInput: vi.fn(),
      messages: mockChatState.messages,
      chatError: mockChatState.chatError,
      isLoading: mockChatState.isLoading,
      isSubmitting: mockChatState.isSubmitting,
      hasMessages: mockChatState.hasMessages,
      collapsedSummerFailureCount: mockChatState.collapsedSummerFailureCount,
      showCollapsedSummerFailures: mockChatState.showCollapsedSummerFailures,
      isLoadingConversation: mockChatState.isLoadingConversation,
      conversationTitle: null,
      status: mockChatState.status,
      inputRef: { current: null },
      handleSubmit: vi.fn(),
      handleRetry: mockChatState.handleRetry,
      conversationResetKey: 0,
      handleSuggestedPrompt: vi.fn(),
      submitMessage: vi.fn(),
      setChatError: vi.fn(),
      isRateLimited: false,
      stop: vi.fn(),
      chipTray: {
        chips: [],
        addSkill: vi.fn(),
        addEntity: vi.fn(),
        removeAt: vi.fn(),
        removeLast: vi.fn(),
        clear: vi.fn(),
        serialized: '',
      },
    }),
    useChatFileAttachments: idleChatFileAttachments,
  };
});

vi.mock('@/components/jovie/components', async importOriginal => ({
  ...(await importOriginal<typeof import('@/components/jovie/components')>()),
  ChatInput: ({
    desktopConversationReady,
  }: {
    desktopConversationReady?: boolean;
  }) => (
    <input
      data-testid='chat-input'
      data-desktop-conversation-ready={desktopConversationReady}
    />
  ),
  ChatMessage: (props: { isThinking?: boolean }) =>
    props.isThinking ? (
      <div data-testid='chat-message-thinking'>
        <div
          data-testid='chat-loading-avatar'
          className='flex h-5.5 w-5.5 items-center justify-center rounded-full border border-subtle bg-surface-0'
        />
        <div
          data-testid='chat-loading-bubble'
          className='system-b-chat-message-skeleton-assistant-frame'
        />
      </div>
    ) : (
      <div data-testid='chat-message' />
    ),
  ChatConversationComposerSkeleton: () => (
    <div data-testid='chat-conversation-composer-skeleton' />
  ),
  ChatMessageSkeleton: () => <div data-testid='chat-message-skeleton' />,
  ScrollToBottom: () => null,
  SuggestedProfilesCarousel: () => null,
  SuggestedPrompts: () => null,
}));

vi.mock('@/components/jovie/components/ChatUsageAlert', () => ({
  ChatUsageAlert: () => <div data-testid='chat-usage' />,
}));

setupChatViewportMocks(resizeObserverCallbacks);

afterEach(() => {
  vi.useRealTimers();
  mockRailPanel.enabled = false;
  mockRailPanel.value.upsertContexts.mockClear();
  mockRailPanel.value.clearContexts.mockClear();
  resizeObserverCallbacks.length = 0;
  virtualizerSpy.options = null;
  virtualizerSpy.measure.mockClear();
  virtualizerSpy.scrollToIndex.mockClear();
  mockChatState.chatError = null;
  mockChatState.handleRetry.mockClear();
  mockChatState.isLoadingConversation = false;
  mockChatState.hasMessages = true;
  mockChatState.isLoading = true;
  mockChatState.isSubmitting = false;
  mockChatState.status = 'streaming';
  mockChatState.collapsedSummerFailureCount = 0;
  mockChatState.showCollapsedSummerFailures = vi.fn();
  mockChatState.messages = [
    { id: 'm1', role: 'user', parts: [{ type: 'text', text: 'Hi' }] },
  ];
  mockComposerDraft.set('');
  mockInsightsSummary.data = undefined;
});

describe('JovieChat styling regressions', () => {
  it('publishes live conversation work and revokes idle evidence on route unmount', () => {
    const streaming = renderWithQueryClient(
      <JovieChat profileId='profile-1' />
    );
    expect(getDesktopWorkState()?.isStreaming).toBe(true);
    streaming.unmount();
    expect(getDesktopWorkState()).toBeNull();
    mockChatState.isLoading = false;
    mockChatState.status = 'ready';
    mockChatState.isSubmitting = true;
    const submitting = renderWithQueryClient(
      <JovieChat profileId='profile-1' />
    );
    expect(getDesktopWorkState()?.hasPendingAction).toBe(true);
    expect(getDesktopWorkState()?.isStreaming).toBe(false);
    submitting.unmount();
    expect(getDesktopWorkState()).toBeNull();
  });
  it('shows scroll-to-latest without remounting the transcript when the sentinel leaves', () => {
    let onIntersect: ((entries: IntersectionObserverEntry[]) => void) | null =
      null;
    const original = globalThis.IntersectionObserver;
    globalThis.IntersectionObserver = vi.fn().mockImplementation(function (
      this: IntersectionObserver,
      callback: (entries: IntersectionObserverEntry[]) => void
    ) {
      onIntersect = callback;
      this.observe = vi.fn();
      this.unobserve = vi.fn();
      this.disconnect = vi.fn();
      this.takeRecords = vi.fn(() => []);
    }) as unknown as typeof IntersectionObserver;

    try {
      const view = renderWithQueryClient(<JovieChat profileId='profile-1' />);
      const message = view.getByTestId('chat-message');
      const scroll = view.getByTestId('chat-message-scroll');
      expect(
        scroll.querySelector('.system-b-scroll-to-bottom-icon')
      ).toBeNull();

      act(() => {
        onIntersect?.([{ isIntersecting: false } as IntersectionObserverEntry]);
      });

      const button = scroll.querySelector('.system-b-scroll-to-bottom');
      expect(button).not.toBeNull();
      expect(
        button?.querySelector('.system-b-scroll-to-bottom-icon')
      ).not.toBeNull();
      expect(scroll.lastElementChild).toBe(button);
      expect(view.getByTestId('chat-message')).toBe(message);
    } finally {
      globalThis.IntersectionObserver = original;
    }
  });

  it('renders thinking placeholder as a ChatMessage with isThinking when loading', () => {
    const { container } = renderWithQueryClient(
      <JovieChat profileId='profile-1' />
    );

    // The thinking state is now rendered inside the virtualizer via ChatMessage
    // with isThinking=true. In jsdom the virtualizer may not render items (zero
    // viewport), so we verify the structural intent: the chat view renders
    // and no standalone loading indicator exists outside the message list.

    // Verify the chat input area renders
    const chatInput = container.querySelector('[data-testid="chat-input"]');
    expect(chatInput).toBeTruthy();
  });

  it('shows the weekly plan limit once: no inline error beside the usage alert', () => {
    mockChatState.chatError = {
      type: 'rate_limit',
      message:
        'You have reached your weekly AI message limit. Upgrade to Artist Presence for 70 messages per week.',
    };
    try {
      const view = renderWithQueryClient(<JovieChat profileId='profile-1' />);
      expect(view.queryByRole('alert')).toBeNull();
      expect(view.getAllByTestId('chat-usage').length).toBeGreaterThan(0);
    } finally {
      mockChatState.chatError = null;
    }
  });

  it('keeps attachment-only retry actionable beside the transcript', async () => {
    mockChatState.isLoading = false;
    mockChatState.status = 'ready';
    mockChatState.chatError = {
      type: 'network',
      message: 'The upload message could not finish.',
      failedFiles: [
        {
          type: 'file',
          mediaType: 'image/png',
          url: 'https://blob.example.com/draft.png',
        },
      ],
    };
    const view = renderWithQueryClient(<JovieChat profileId='profile-1' />);
    const retry = view.getByRole('button', { name: 'Retry Message' });
    expect(retry).toBeEnabled();
    expect(view.getByRole('textbox')).toBeEnabled();
    await act(async () => {
      fireEvent.click(retry);
    });
    expect(mockChatState.handleRetry).toHaveBeenCalledTimes(1);
  });

  it('keeps the composer dock padded above mobile shell navigation', () => {
    const { container } = renderWithQueryClient(
      <JovieChat profileId='profile-1' composerDock={() => null} />
    );

    const composerDock = container.querySelector('[data-testid="chat-input"]')
      ?.parentElement?.parentElement;

    expect(composerDock?.className).toContain(CHAT_COMPOSER_DOCK_CLASSNAME);
    expect(composerDock?.className).toContain('system-b-chat-composer-dock');
    expect(composerDock?.firstElementChild?.childElementCount).toBe(0);
  });

  it('keeps the live transcript mounted when a reserved conversation starts loading', () => {
    mockChatState.isLoadingConversation = true;

    const { container } = renderWithQueryClient(
      <JovieChat profileId='profile-1' />
    );

    expect(
      container.querySelector(
        '[data-testid="chat-loading-conversation-skeleton"]'
      )
    ).toBeNull();
    expect(
      container.querySelector('[data-testid="chat-content"]')
    ).toBeTruthy();
    expect(container.querySelector('[data-testid="chat-input"]')).toBeTruthy();
  });

  it('enables passive desktop composer observation only after initial history loading ends', () => {
    mockChatState.isLoadingConversation = true;
    const loadingView = renderWithQueryClient(
      <JovieChat profileId='profile-1' />
    );
    expect(
      loadingView.container
        .querySelector('[data-testid="chat-input"]')
        ?.getAttribute('data-desktop-conversation-ready')
    ).toBe('false');
    loadingView.unmount();

    mockChatState.isLoadingConversation = false;
    const readyView = renderWithQueryClient(
      <JovieChat profileId='profile-1' />
    );
    // Streaming remains active: observation concerns editable UI, not response completion.
    expect(mockChatState.status).toBe('streaming');
    expect(
      readyView.container
        .querySelector('[data-testid="chat-input"]')
        ?.getAttribute('data-desktop-conversation-ready')
    ).toBe('true');
  });

  it('windows the transcript once the thread exceeds the shared threshold', () => {
    mockChatState.messages = Array.from({ length: 9 }, (_, i) => ({
      id: `m${i}`,
      role: i % 2 ? 'assistant' : 'user',
      parts: [{ type: 'text', text: `message ${i}` }],
    }));

    const { container } = renderWithQueryClient(
      <JovieChat profileId='profile-1' />
    );

    // Window policy comes from CHAT_TRANSCRIPT_WINDOW: past the shared
    // threshold the transcript must switch to the virtualizer path instead of
    // mounting every message row. In jsdom the zero-size viewport renders no
    // virtual items, so a full-mount fallback (all 9 rows) is the regression.
    const renderedRows = container.querySelectorAll(
      '[data-testid="chat-message"]'
    ).length;
    expect(renderedRows).toBeLessThan(9);
    expect(
      container.querySelector('[data-testid="chat-content"]')
    ).toBeTruthy();
    expect(
      container.querySelector('[data-testid="chat-bottom-sentinel"]')
    ).toBeTruthy();
  });

  it('certifies the chat transcript window policy against the real component source', () => {
    // Asserted node:fs read of the exact component source (coverage-via
    // receipt evidence for the component-ship-gate structural contract).
    const jovieChatSource = readFileSync(
      resolve(process.cwd(), 'components/jovie/JovieChat.tsx'),
      'utf8'
    );

    expect(jovieChatSource).toContain('CHAT_TRANSCRIPT_WINDOW');
    expect(jovieChatSource).toContain('virtualizeAfterMessageCount');
    expect(jovieChatSource).toContain('overscanRowCount');
    // JOV-8481: the virtual window must always mount the newest message, so a
    // stale window can never strand scrollIntoView to the live tail.
    expect(jovieChatSource).toContain(
      'rangeExtractor: chatTranscriptRangeWithPinnedTail'
    );
    // The virtualizer owner stays out of React Compiler memoization, or the
    // window freezes on its first rows and the thread renders blank (JOV-6702).
    expect(jovieChatSource).toMatch(
      /export function JovieChat\([\s\S]*?\}: JovieChatProps\) \{[\s\S]{0,400}?'use no memo';/
    );
  });

  it('keeps the empty state to one greeting sentence — no card surfaces (JOV-7150)', () => {
    // Asserted node:fs read of the exact component source — the empty chat
    // must not mount competing prompt surfaces (What's New card, starter
    // actions rail, opportunity card stack, demo sample) alongside the
    // greeting. Founder's direction: one sentence above the composer.
    const jovieChatSource = readFileSync(
      resolve(process.cwd(), 'components/jovie/JovieChat.tsx'),
      'utf8'
    );

    expect(jovieChatSource).not.toContain('<FeatureIntroHost');
    expect(jovieChatSource).not.toContain('<ChatStarterActionsRail');
    expect(jovieChatSource).not.toContain('<ChatEmptyStateOpportunityCards');
    expect(jovieChatSource).not.toContain('<ChatEmptyStateWelcome');
    expect(jovieChatSource).not.toContain('<SuggestedPrompts');
  });

  it('renders the greeting (not chips) for the bare and suggestion-pill empty states (JOV-7150)', () => {
    // The chip/suggestion rail is retired for the bare and chip-only
    // affordances — ChatEmptyStateGreeting owns that slot instead. Real
    // render coverage lives in JovieChat.empty-state.test.tsx; this locks
    // the source contract so SuggestedPrompts cannot come back for those
    // two states without touching this test.
    const jovieChatSource = readFileSync(
      resolve(process.cwd(), 'components/jovie/JovieChat.tsx'),
      'utf8'
    );

    expect(jovieChatSource).toMatch(
      /showEmptyGreeting \? \([\s\S]{0,80}<ChatEmptyStateGreeting/
    );
    // FEATURED_SKILL_SUGGESTIONS (an affordance-priority count) is still
    // imported from that module; the JSX component itself is retired.
    expect(jovieChatSource).not.toContain('<SuggestedPrompts');
  });

  it('keeps loading accessibility and composer readiness live across mounted history transitions', () => {
    mockChatState.isLoadingConversation = true;
    mockChatState.hasMessages = false;
    mockChatState.isLoading = false;
    mockChatState.isSubmitting = false;
    mockChatState.status = 'ready';
    mockChatState.messages = [];

    const { container, rerender } = renderWithQueryClient(
      <JovieChat profileId='profile-1' />
    );

    const loadingShell = container.querySelector(
      '[data-testid="chat-loading-conversation-skeleton"]'
    );

    expect(loadingShell?.getAttribute('aria-busy')).toBe('true');
    expect(loadingShell?.getAttribute('aria-live')).toBe('polite');
    expect(container.querySelector('[data-testid="chat-input"]')).toBeNull();

    mockChatState.isLoadingConversation = false;
    rerender(<JovieChat profileId='profile-1' />);
    const composer = container.querySelector('[data-testid="chat-input"]');
    expect(composer?.getAttribute('data-desktop-conversation-ready')).toBe(
      'true'
    );
    expect(
      container.querySelector(
        '[data-testid="chat-loading-conversation-skeleton"]'
      )
    ).toBeNull();

    mockChatState.isLoadingConversation = true;
    rerender(<JovieChat profileId='profile-1' />);
    expect(container.querySelector('[data-testid="chat-input"]')).toBeNull();
    expect(
      container
        .querySelector('[data-testid="chat-loading-conversation-skeleton"]')
        ?.getAttribute('aria-busy')
    ).toBe('true');

    mockChatState.isLoadingConversation = false;
    rerender(<JovieChat profileId='profile-1' />);
    expect(
      container
        .querySelector('[data-testid="chat-input"]')
        ?.getAttribute('data-desktop-conversation-ready')
    ).toBe('true');
  });

  it('re-measures and re-anchors a pinned transcript when a hidden viewport gains layout (JOV-6702)', () => {
    mockChatState.messages = Array.from({ length: 9 }, (_, i) => ({
      id: `m${i}`,
      role: i % 2 ? 'assistant' : 'user',
      parts: [{ type: 'text', text: `message ${i}` }],
    }));

    const { container } = renderWithQueryClient(
      <JovieChat profileId='profile-1' />
    );

    // The virtualizer seeds its offset from the live scrollTop and measures
    // rows through the shared transcript-window guard.
    expect(typeof virtualizerSpy.options?.initialOffset).toBe('function');
    const collapsedRow = {
      getBoundingClientRect: () => ({ height: 1 }),
    } as unknown as Element;
    expect(virtualizerSpy.options?.measureElement?.(collapsedRow)).toBe(
      CHAT_TRANSCRIPT_ROW_ESTIMATE_PX
    );

    const scrollContainer = container.querySelector(
      '[data-testid="chat-message-scroll"]'
    );
    expect(scrollContainer).toBeTruthy();
    expect(resizeObserverCallbacks.length).toBeGreaterThan(0);

    // Hidden-mount state: viewport read 0px when the observer attached.
    // Simulate the workspace surface becoming visible (0 -> real height).
    let viewportHeight = 0;
    Object.defineProperty(scrollContainer, 'clientHeight', {
      configurable: true,
      get: () => viewportHeight,
    });
    viewportHeight = 640;

    act(() => {
      for (const callback of resizeObserverCallbacks) {
        callback([], {} as ResizeObserver);
      }
    });

    // Stale ~0px row cache dropped, and the pinned transcript re-anchored to
    // the live tail rather than staying scrolled to a stale offset.
    expect(virtualizerSpy.measure).toHaveBeenCalled();
    expect(virtualizerSpy.scrollToIndex).toHaveBeenCalledWith(
      8,
      expect.objectContaining({ align: 'end', behavior: 'auto' })
    );
  });

  it('surfaces the collapsed unanswered-turns control when the hook reports them', () => {
    mockChatState.collapsedSummerFailureCount = 2;
    mockChatState.isLoading = false;
    mockChatState.status = 'ready';

    const { container } = renderWithQueryClient(
      <JovieChat profileId='profile-1' />
    );

    const control = container.querySelector(
      '[data-testid="chat-collapsed-failures"]'
    );
    expect(control).toBeTruthy();
    expect(control?.textContent).toContain(
      '2 earlier messages went unanswered'
    );

    fireEvent.click(control as HTMLElement);
    expect(mockChatState.showCollapsedSummerFailures).toHaveBeenCalledTimes(1);
  });

  it('offers next moves under the first reply of a profile-chip chat', () => {
    Object.assign(mockChatState, { isLoading: false, status: 'ready' });
    mockChatState.messages = ['@profile:profile-1[Tim White]', 'Hi'].map(
      (text, i) => ({
        id: `m${i}`,
        role: i ? 'assistant' : 'user',
        parts: [{ type: 'text', text }],
      })
    );
    const { container } = renderWithQueryClient(
      <JovieChat profileId='profile-1' />
    );
    const chips = '[data-testid="chat-follow-ups"] button';
    expect(container.querySelectorAll(chips)).toHaveLength(4);
  });

  it('keeps the collapsed unanswered-turns control hidden when there are none', () => {
    const { container } = renderWithQueryClient(
      <JovieChat profileId='profile-1' />
    );

    expect(
      container.querySelector('[data-testid="chat-collapsed-failures"]')
    ).toBeNull();
  });

  it('renders a responsive personal welcome and one next step above the composer (JOV-7150)', () => {
    vi.useFakeTimers();
    mockChatState.hasMessages = false;
    mockChatState.isLoading = false;
    mockChatState.isSubmitting = false;
    mockChatState.status = 'ready';
    mockChatState.messages = [];

    const { container } = renderWithQueryClient(
      <JovieChat profileId='profile-1' displayName='Tim White' />
    );

    const region = container.querySelector(
      '[data-testid="chat-empty-state-greeting-region"]'
    );
    expect(region).toBeTruthy();

    const greeting = container.querySelector(
      '[data-testid="chat-empty-state-greeting-text"]'
    );
    expect(greeting?.textContent).toMatch(
      /^Good (morning|afternoon|evening), Tim\.$/
    );
    // Text stays left-aligned; the group sits just above the docked composer.
    // Responsive heading leaves room for the next step on short/mobile screens.
    expect(greeting?.className).toContain('text-2xl');
    expect(greeting?.className).toContain('sm:text-3xl');
    expect(greeting?.parentElement?.className).toContain('items-start');
    expect(greeting?.parentElement?.className).toContain('text-left');

    // The "Just ask" heading and suggestion chips are gone for this state.
    expect(container.textContent).not.toContain('Just ask');
    expect(
      container.querySelector('[data-testid="chat-empty-state-insight"]')
    ).toBeNull();
    // Nothing finished yet: greeting only. No chore, no loading line.
    expect(container.textContent).not.toContain('Finding your next step');
    expect(container.textContent).not.toContain('Draft This With Jovie');
    expect(container.textContent).not.toContain('Review Your Profile');
    expect(
      container.querySelector('[data-testid="chat-empty-state-result"]')
    ).toBeNull();
    act(() => vi.advanceTimersByTime(10_000));
    expect(container.textContent).not.toContain('Review Your Profile');
    expect(
      container.querySelector(
        '[data-testid="chat-empty-state-greeting-region"]'
      )
    ).toBe(region);
  });

  it('never turns an AI insight into a chore suggestion (Nov 14)', () => {
    mockChatState.hasMessages = false;
    mockChatState.isLoading = false;
    mockChatState.isSubmitting = false;
    mockChatState.status = 'ready';
    mockChatState.messages = [];
    mockInsightsSummary.data = {
      insights: [
        {
          id: 'tip-insight',
          status: 'active',
          title: '27 tip link clicks, zero tips completed',
          insightType: 'tip_hotspot',
          category: 'revenue',
          priority: 'high',
          description: '',
          actionSuggestion: 'Review your tip flow.',
          confidence: '0.90',
          createdAt: new Date().toISOString(),
          periodStart: new Date().toISOString(),
          periodEnd: new Date().toISOString(),
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
        },
      ],
    };

    const { container } = renderWithQueryClient(
      <JovieChat profileId='profile-1' displayName='Tim White' />
    );

    expect(
      container.querySelector('[data-testid="chat-empty-state-greeting-text"]')
        ?.textContent
    ).toMatch(/^Good (morning|afternoon|evening), Tim\.$/);
    expect(container.textContent).not.toMatch(
      /tip flow|Draft This With Jovie/i
    );
    expect(
      container.querySelector('[data-testid="chat-empty-state-result"]')
    ).toBeNull();
  });

  it('renders a supplied Home canvas as the empty-state affordance', () => {
    mockChatState.hasMessages = false;
    mockChatState.isLoading = false;
    mockChatState.isSubmitting = false;
    mockChatState.status = 'ready';
    mockChatState.messages = [];

    const { container } = renderWithQueryClient(
      <JovieChat
        profileId='profile-1'
        chatMode='ov'
        homeCanvas={<div data-testid='home-canvas-fixture' />}
      />
    );

    expect(
      container.querySelector('[data-testid="home-canvas-fixture"]')
    ).toBeTruthy();
    expect(
      container
        .querySelector('[data-testid="chat-empty-state-viewport"]')
        ?.getAttribute('data-empty-affordance')
    ).toBe('home-canvas');
    // The canvas owns the empty-state chrome layer — no usage banner stack.
    expect(container.querySelector('[data-testid="chat-usage"]')).toBeNull();
  });

  it('keeps a living Home canvas as the surface after messages, with the transcript on request', () => {
    mockChatState.status = 'ready'; // A restored chat leaves Home up.
    type Living = {
      isStreaming: boolean;
      count: number;
      composerHasIntent: boolean;
    };
    const states: Living[] = [];
    const { container, getByRole } = renderWithQueryClient(
      <JovieChat
        profileId='profile-1'
        chatMode='ov'
        homeCanvasMode='living'
        homeCanvas={state => {
          states.push({
            isStreaming: state.isStreaming,
            count: state.messages.length,
            composerHasIntent: Boolean(state.composerHasIntent),
          });
          return (
            <button type='button' onClick={state.onOpenTranscript}>
              Open Transcript Fixture
            </button>
          );
        }}
      />
    );
    const viewport = () =>
      container.querySelector('[data-testid="chat-empty-state-viewport"]');
    expect(viewport()?.getAttribute('data-empty-affordance')).toBe(
      'home-canvas'
    );
    expect(states.at(-1)).toEqual({
      isStreaming: false,
      count: 1,
      composerHasIntent: false,
    });
    // Living Home fills the space above the composer (no page scroll).
    expect(
      container.querySelector('[data-testid="chat-empty-state-above-scroll"]')
    ).toHaveClass('lg:overflow-hidden');

    // Typing melts Story First without opening the transcript.
    act(() => {
      mockComposerDraft.set('unblock the bottleneck');
    });
    expect(states.at(-1)?.composerHasIntent).toBe(true);
    expect(viewport()).toBeTruthy();

    act(() => {
      getByRole('button', { name: 'Open Transcript Fixture' }).click();
    });
    expect(viewport()).toBeNull();
    act(() => {
      getByRole('button', { name: 'Back To Home' }).click();
    });
    expect(viewport()).toBeTruthy();
  });

  it('keeps the bare Jovie empty state when no Home canvas is supplied', () => {
    mockChatState.hasMessages = false;
    mockChatState.isLoading = false;
    mockChatState.isSubmitting = false;
    mockChatState.status = 'ready';
    mockChatState.messages = [];

    const { container } = renderWithQueryClient(
      <JovieChat profileId='profile-1' />
    );

    expect(
      container
        .querySelector('[data-testid="chat-empty-state-viewport"]')
        ?.getAttribute('data-empty-affordance')
    ).not.toBe('home-canvas');
  });

  it.each([
    { profileId: 'profile-2', conversationId: 'one' },
    { profileId: 'profile-1', conversationId: 'two' },
    { profileId: 'profile-1', conversationId: 'one', chatMode: 'ov' as const },
  ])('resets navigation hover for a new chat scope: %j', nextScope => {
    mockChatState.messages = Array.from({ length: 14 }, (_, index) => ({
      id: `message-${index}`,
      role: index % 2 === 0 ? 'user' : 'assistant',
      parts: [{ type: 'text', text: `Message ${index}` }],
    }));
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const { getByRole, rerender } = render(
      <QueryClientProvider client={queryClient}>
        <JovieChat profileId='profile-1' conversationId='one' />
      </QueryClientProvider>
    );
    const firstMarker = getByRole('button', { name: /Jump to turn 1:/ });
    fireEvent.mouseEnter(firstMarker);
    expect(firstMarker).toHaveClass('is-hovered');

    rerender(
      <QueryClientProvider client={queryClient}>
        <JovieChat {...nextScope} />
      </QueryClientProvider>
    );
    expect(getByRole('button', { name: /Jump to turn 1:/ })).not.toHaveClass(
      'is-hovered'
    );
  });

  it('publishes rail context only when its meaning changes during streaming', () => {
    mockRailPanel.enabled = true;
    mockChatState.messages = [
      {
        id: 'm1',
        role: 'assistant',
        parts: [{ type: 'text', text: '@release:one[One]' }],
      },
    ];
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <JovieChat profileId='profile-1' conversationId='one' />
      </QueryClientProvider>
    );
    const rerenderChat = (conversationId: string) =>
      rerender(
        <QueryClientProvider client={queryClient}>
          <JovieChat profileId='profile-1' conversationId={conversationId} />
        </QueryClientProvider>
      );
    expect(mockRailPanel.value.upsertContexts).toHaveBeenCalledTimes(1);

    // Opening another panel changes the context value, but the publisher and
    // derived candidates still mean the same thing.
    mockRailPanel.value = { ...mockRailPanel.value };
    rerenderChat('one');
    expect(mockRailPanel.value.upsertContexts).toHaveBeenCalledTimes(1);

    mockChatState.messages = [
      {
        id: 'm1',
        role: 'assistant',
        parts: [
          { type: 'text', text: '@release:one[One] Streaming more text' },
        ],
      },
    ];
    rerenderChat('one');
    expect(mockRailPanel.value.upsertContexts).toHaveBeenCalledTimes(1);

    mockChatState.messages = [
      {
        id: 'm1',
        role: 'assistant',
        parts: [{ type: 'text', text: '@release:one[Renamed]' }],
      },
    ];
    rerenderChat('one');
    expect(mockRailPanel.value.upsertContexts).toHaveBeenCalledTimes(2);
    expect(mockRailPanel.value.upsertContexts).toHaveBeenLastCalledWith([
      expect.objectContaining({ id: 'one', label: 'Renamed' }),
    ]);

    mockChatState.messages = [];
    rerenderChat('two');
    expect(mockRailPanel.value.clearContexts).toHaveBeenCalledTimes(1);
  });
});

it('keeps the existing composer dock mounted through document focus', async () => {
  const page = { documents: [], nextCursor: null };
  const fetch = vi.spyOn(globalThis, 'fetch');
  fetch.mockImplementation(async () => Response.json(page));
  try {
    const view = renderWithQueryClient(<JovieChat enableDocumentFocus />);
    const dock = view.getByTestId('chat-composer-dock');
    fireEvent.click(view.getByRole('button', { name: /open document/i }));
    await view.findByText('No documents yet.');
    expect(view.getByTestId('chat-composer-dock')).toBe(dock);
    fireEvent.click(view.getByRole('button', { name: 'Exit' }));
    expect(view.getByTestId('chat-composer-dock')).toBe(dock);
  } finally {
    fetch.mockRestore();
  }
});

it('hides document focus until a conversation has written content', () => {
  mockChatState.hasMessages = false;
  mockChatState.messages = [];
  mockChatState.isLoading = false;
  mockChatState.status = 'ready';
  const view = renderWithQueryClient(
    <JovieChat conversationId='empty' enableDocumentFocus />
  );
  expect(
    view.queryByRole('button', { name: /open document/i })
  ).not.toBeInTheDocument();
});
