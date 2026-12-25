import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ChatPageClient } from '@/app/app/(shell)/chat/ChatPageClient';
import type { DashboardData } from '@/app/app/(shell)/dashboard/actions/dashboard-data';
import { DashboardDataProvider } from '@/app/app/(shell)/dashboard/DashboardDataContext';
import {
  PreviewPanelProvider,
  usePreviewPanelData,
  usePreviewPanelState,
} from '@/app/app/(shell)/dashboard/PreviewPanelContext';
import { APP_ROUTES } from '@/constants/routes';
import {
  FounderDoorProvider,
  useFounderDoor,
} from '@/contexts/FounderDoorContext';
import { requestNewChat } from '@/lib/chat/new-chat-intent';
import { env } from '@/lib/env-client';
import { fastRender } from '@/tests/utils/fast-render';
import {
  baseDashboardData,
  dashboardDataWithoutProfile,
} from './chat-page.test-fixtures';

// Controllable mocks
const mockReplace = vi.fn();
const mockSetHeaderBadge = vi.fn();
const mockSetHeaderActions = vi.fn();
const mockSuccessNotification = vi.fn();
const mockErrorNotification = vi.fn();
const {
  mockClosePreviewPanel,
  mockOpenPreviewPanel,
  mockPreviewPanelState,
  mockSentryAddBreadcrumb,
  mockSentryCaptureMessage,
  mockSetPreviewData,
  mockTogglePreviewPanel,
  mockUseRegisterRightPanel,
  mockNavigationReady,
} = vi.hoisted(() => ({
  mockClosePreviewPanel: vi.fn(),
  mockOpenPreviewPanel: vi.fn(),
  mockPreviewPanelState: { isOpen: false },
  mockSentryAddBreadcrumb: vi.fn(),
  mockSentryCaptureMessage: vi.fn(),
  mockSetPreviewData: vi.fn(),
  mockTogglePreviewPanel: vi.fn(),
  mockUseRegisterRightPanel: vi.fn(),
  mockNavigationReady: vi.fn(),
}));

vi.mock(
  '@/components/features/dashboard/NavigationDestinationReady',
  async () => {
    const { useEffect } = await import('react');
    return {
      NavigationDestinationReady: () => {
        useEffect(() => {
          mockNavigationReady();
        }, []);
        return null;
      },
    };
  }
);

let mockSearchParams = new URLSearchParams();
let mockJovieChatShouldThrow = false;

function hasRegisteredRightPanel(): boolean {
  return mockUseRegisterRightPanel.mock.calls.some(([panel]) => panel !== null);
}

vi.mock(
  '@/app/app/(shell)/chat/DeferredJovieChat',
  () => import('@/components/jovie/JovieChat')
);
vi.mock('next/dynamic', () => ({
  default: () =>
    function DynamicWrapper(props: Record<string, unknown>) {
      return React.createElement('div', {
        'data-testid': 'dynamic-import-stub',
        ...props,
      });
    },
}));

const mockRouter = {
  push: vi.fn(),
  replace: mockReplace,
  back: vi.fn(),
  refresh: vi.fn(),
};

vi.mock('next/navigation', () => ({
  useRouter: () => mockRouter,
  useSearchParams: () => mockSearchParams,
  usePathname: () => '/app/chat',
}));

vi.mock('@tanstack/react-query', async () => {
  const actual = await vi.importActual<typeof import('@tanstack/react-query')>(
    '@tanstack/react-query'
  );
  return {
    ...actual,
    useQueryClient: () => ({
      invalidateQueries: vi.fn().mockResolvedValue(undefined),
    }),
  };
});

vi.mock('@/lib/sentry/client-lite', () => ({
  addBreadcrumb: mockSentryAddBreadcrumb,
  captureMessage: mockSentryCaptureMessage,
}));

vi.mock('@/contexts/HeaderActionsContext', () => ({
  useSetHeaderActions: () => ({
    setHeaderActions: mockSetHeaderActions,
    setHeaderBadge: mockSetHeaderBadge,
  }),
}));

// Track the onTitleChange callback from JovieChat
let capturedOnTitleChange: ((title: string | null) => void) | undefined;
let capturedOnConversationCreate:
  | ((id: string, phase?: 'reserved' | 'completed') => void)
  | undefined;

vi.mock('@/components/jovie/JovieChat', () => ({
  JovieChat: (props: {
    profileId?: string;
    conversationId?: string;
    onConversationCreate?: (id: string) => void;
    onTitleChange?: (title: string | null) => void;
    initialQuery?: string;
    isFirstSession?: boolean;
    chatMode?: 'ov';
  }) => {
    if (mockJovieChatShouldThrow) {
      throw new Error('simulated chat render failure');
    }
    capturedOnTitleChange = props.onTitleChange;
    capturedOnConversationCreate = props.onConversationCreate;
    return React.createElement('div', {
      'data-testid': 'jovie-chat',
      'data-profile-id': props.profileId,
      'data-conversation-id': props.conversationId ?? '',
      'data-is-first-session': props.isFirstSession ? 'true' : 'false',
      'data-chat-mode': props.chatMode ?? '',
    });
  },
}));

vi.mock('@/lib/hooks/useNotifications', () => ({
  useNotifications: () => ({
    success: mockSuccessNotification,
    info: vi.fn(),
    error: mockErrorNotification,
  }),
}));

vi.mock(
  '@/app/app/(shell)/dashboard/PreviewPanelContext',
  async importOriginal => {
    const actual =
      await importOriginal<
        typeof import('@/app/app/(shell)/dashboard/PreviewPanelContext')
      >();
    return {
      ...actual,
      usePreviewPanelData: () =>
        actual.usePreviewPanelContext() ?? {
          previewData: null,
          setPreviewData: mockSetPreviewData,
        },
      usePreviewPanelState: () =>
        actual.usePreviewPanelContext() ?? {
          isOpen: mockPreviewPanelState.isOpen,
          open: mockOpenPreviewPanel,
          close: mockClosePreviewPanel,
          toggle: mockTogglePreviewPanel,
        },
    };
  }
);

vi.mock('@/hooks/useRegisterRightPanel', () => ({
  useRegisterRightPanel: (...args: unknown[]) =>
    mockUseRegisterRightPanel(...args),
}));

vi.mock('@/lib/queries/useDashboardSocialLinksQuery', () => {
  const socialLinks = { data: [], isLoading: false };
  return { useDashboardSocialLinksQuery: () => socialLinks };
});

vi.mock('@/lib/queries/useChatMutations', () => ({
  useDeleteConversationMutation: () => ({ mutateAsync: vi.fn() }),
  useCreateConversationMutation: () => ({ mutateAsync: vi.fn() }),
  useAddMessagesMutation: () => ({ mutateAsync: vi.fn() }),
}));

function renderChatPage(conversationId?: string, isFirstSession?: boolean) {
  return fastRender(
    <DashboardDataProvider value={baseDashboardData}>
      <ChatPageClient
        conversationId={conversationId}
        isFirstSession={isFirstSession}
      />
    </DashboardDataProvider>
  );
}

function ProfileRail() {
  const { isOpen, open } = usePreviewPanelState();
  const { previewData } = usePreviewPanelData();
  return isOpen ? (
    <aside>{previewData?.displayName ?? 'Loading profile'}</aside>
  ) : (
    <button type='button' onClick={open}>
      Open profile
    </button>
  );
}

function workOrChat(scope: 'app-shell' | 'chat') {
  return (
    <DashboardDataProvider value={baseDashboardData}>
      <PreviewPanelProvider scope={scope}>
        {scope === 'chat' ? <ChatPageClient /> : 'Work'}
        <ProfileRail />
      </PreviewPanelProvider>
    </DashboardDataProvider>
  );
}

describe('ChatPageClient', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    mockSearchParams = new URLSearchParams();
    capturedOnTitleChange = undefined;
    mockSuccessNotification.mockReset();
    mockErrorNotification.mockReset();
    mockSetPreviewData.mockReset();
    mockPreviewPanelState.isOpen = false;
    globalThis.sessionStorage.clear();
    capturedOnConversationCreate = undefined;
    mockJovieChatShouldThrow = false;
  });

  it('renders JovieChat with profileId from selected profile', () => {
    const { getByTestId } = renderChatPage();
    const chat = getByTestId('jovie-chat');
    expect(chat.getAttribute('data-profile-id')).toBe('profile-1');
  });

  it('does not mark chat ready when the chat surface throws', () => {
    mockJovieChatShouldThrow = true;

    const { container } = renderChatPage();

    expect(container.textContent).toContain(
      'Something went wrong loading chat. Please try again.'
    );
    expect(screen.getByTestId('chat-error-state').tagName).toBe('OUTPUT');
    expect(mockNavigationReady).not.toHaveBeenCalled();
  });

  it('passes conversationId to JovieChat', () => {
    const { getByTestId } = renderChatPage('conv-123');
    const chat = getByTestId('jovie-chat');
    expect(chat.getAttribute('data-conversation-id')).toBe('conv-123');
  });

  it('uses history.replaceState for the first conversation on the chat root', () => {
    window.history.replaceState({}, '', APP_ROUTES.CHAT);
    const replaceStateSpy = vi.spyOn(History.prototype, 'replaceState');

    try {
      renderChatPage();

      expect(capturedOnConversationCreate).toBeDefined();
      capturedOnConversationCreate?.('conv-123');

      expect(replaceStateSpy).toHaveBeenCalledTimes(1);
      expect(replaceStateSpy.mock.calls[0]?.[1]).toBe('');
      expect(replaceStateSpy.mock.calls[0]?.[2]).toBe(
        `${APP_ROUTES.CHAT}/conv-123`
      );
      expect(mockReplace).not.toHaveBeenCalled();
    } finally {
      replaceStateSpy.mockRestore();
    }
  });

  it('reserves the thread URL without Next.js navigation when the answer starts', () => {
    window.history.replaceState({}, '', APP_ROUTES.CHAT);
    const nativeReplaceState = History.prototype.replaceState;
    const nativeSpy = vi.fn(function (
      this: History,
      data: unknown,
      unused: string,
      url?: string | URL | null
    ) {
      return nativeReplaceState.call(this, data, unused, url);
    });
    History.prototype.replaceState = nativeSpy;
    const nextPatchedReplaceState = vi.fn();
    window.history.replaceState = nextPatchedReplaceState;

    try {
      renderChatPage();
      capturedOnConversationCreate?.('conv-123', 'reserved');

      expect(nextPatchedReplaceState).not.toHaveBeenCalled();
      expect(mockReplace).not.toHaveBeenCalled();
      expect(nativeSpy).toHaveBeenCalledTimes(1);
      expect(window.location.pathname).toBe(`${APP_ROUTES.CHAT}/conv-123`);
    } finally {
      History.prototype.replaceState = nativeReplaceState;
    }
  });

  it('marks no-conversation route as first session', () => {
    const { getByTestId } = renderChatPage(undefined, true);
    const chat = getByTestId('jovie-chat');
    expect(chat.getAttribute('data-is-first-session')).toBe('true');
  });

  it('marks conversation route as not first session', () => {
    const { getByTestId } = renderChatPage('conv-123');
    const chat = getByTestId('jovie-chat');
    expect(chat.getAttribute('data-is-first-session')).toBe('false');
  });

  it('passes onTitleChange callback to JovieChat', () => {
    renderChatPage('conv-123');
    expect(capturedOnTitleChange).toBeDefined();
  });

  it('seeds the header badge from the server thread title on mount', () => {
    fastRender(
      <DashboardDataProvider value={baseDashboardData}>
        <ChatPageClient
          conversationId='conv-123'
          initialConversationTitle='Release Planning Conversation'
        />
      </DashboardDataProvider>
    );

    expect(mockSetHeaderBadge).toHaveBeenCalledWith(
      expect.objectContaining({
        props: expect.objectContaining({
          title: 'Release Planning Conversation',
        }),
      })
    );
  });

  it('preserves the existing title when header actions rerender', () => {
    const { rerender } = fastRender(
      <DashboardDataProvider value={baseDashboardData}>
        <ChatPageClient
          conversationId='conv-123'
          initialConversationTitle='Release Planning Conversation'
        />
      </DashboardDataProvider>
    );

    rerender(
      <DashboardDataProvider value={baseDashboardData}>
        <ChatPageClient
          conversationId='conv-123'
          initialConversationTitle='Release Planning Conversation'
        />
      </DashboardDataProvider>
    );

    expect(mockSetHeaderBadge).toHaveBeenLastCalledWith(
      expect.objectContaining({
        props: expect.objectContaining({
          title: 'Release Planning Conversation',
        }),
      })
    );
    expect(mockSetHeaderActions.mock.calls.at(-1)?.[0]).not.toBeNull();
  });

  it('updates the title for another conversation and shows New Chat for a new chat', () => {
    const { rerender } = fastRender(
      <DashboardDataProvider value={baseDashboardData}>
        <ChatPageClient
          conversationId='conv-123'
          initialConversationTitle='Release Planning Conversation'
        />
      </DashboardDataProvider>
    );

    rerender(
      <DashboardDataProvider value={baseDashboardData}>
        <ChatPageClient
          conversationId='conv-456'
          initialConversationTitle='Artwork Conversation'
        />
      </DashboardDataProvider>
    );

    expect(mockSetHeaderBadge).toHaveBeenLastCalledWith(
      expect.objectContaining({
        props: expect.objectContaining({ title: 'Artwork Conversation' }),
      })
    );
    expect(document.title).toBe('Artwork Conversation | Jovie');

    rerender(
      <DashboardDataProvider value={baseDashboardData}>
        <ChatPageClient />
      </DashboardDataProvider>
    );

    expect(mockSetHeaderBadge.mock.lastCall?.[0]?.props.title).toBeNull();
    expect(mockSetHeaderActions).toHaveBeenLastCalledWith(null);
    expect(document.title).toBe('New Chat | Jovie');
  });

  it('sets header badge when title changes to non-null', async () => {
    renderChatPage('conv-123');
    expect(capturedOnTitleChange).toBeDefined();

    // Simulate title change from the chat hook
    capturedOnTitleChange!('My New Chat Title');

    await waitFor(() => {
      expect(mockSetHeaderBadge).toHaveBeenCalledWith(
        expect.objectContaining({
          props: expect.objectContaining({ title: 'My New Chat Title' }),
        })
      );
    });
  });

  it('updates the browser title when a live conversation receives its title', () => {
    renderChatPage();
    act(() => capturedOnTitleChange?.('Release plan'));
    expect(document.title).toBe('Release plan | Jovie');
  });

  it('clears a chat created in place when New Chat targets the same route', () => {
    renderChatPage();
    const previousChat = screen.getByTestId('jovie-chat');
    act(() => {
      capturedOnConversationCreate?.('created-in-place', 'completed');
      capturedOnTitleChange?.('Previous conversation');
    });

    act(() => requestNewChat());

    expect(screen.getByTestId('jovie-chat')).not.toBe(previousChat);
    expect(mockSetHeaderBadge.mock.lastCall?.[0]?.props.title).toBeNull();
    expect(mockSetHeaderActions).toHaveBeenLastCalledWith(null);
    expect(document.title).toBe('New Chat | Jovie');
  });

  it('preserves the server title when an existing chat briefly reports null', async () => {
    fastRender(
      <DashboardDataProvider value={baseDashboardData}>
        <ChatPageClient
          conversationId='conv-123'
          initialConversationTitle='Release Planning Conversation'
        />
      </DashboardDataProvider>
    );
    expect(capturedOnTitleChange).toBeDefined();

    capturedOnTitleChange!(null);

    await waitFor(() => {
      expect(mockSetHeaderBadge).toHaveBeenLastCalledWith(
        expect.objectContaining({
          props: expect.objectContaining({
            title: 'Release Planning Conversation',
          }),
        })
      );
    });
  });

  it('cleans up header badge on unmount', () => {
    const { unmount } = renderChatPage('conv-123');

    // Clear previous calls
    mockSetHeaderBadge.mockClear();

    unmount();

    // Should set badge to null on cleanup
    expect(mockSetHeaderBadge).toHaveBeenCalledWith(null);
  });

  it('registers header actions on mount', () => {
    renderChatPage('conv-123');

    const headerActions = mockSetHeaderActions.mock.calls.at(-1)?.[0];

    expect(headerActions).not.toBeNull();
    expect(headerActions).toEqual(
      expect.objectContaining({
        type: expect.anything(),
      })
    );
  });

  it('leaves the new-chat header action slot clear for the shell-owned rail toggle', () => {
    renderChatPage();

    const headerActions = mockSetHeaderActions.mock.calls.at(-1)?.[0];
    expect(headerActions).toBeNull();
  });

  it('shows the profile when opened after moving from Work to Chat with cached links', () => {
    const { rerender } = fastRender(workOrChat('app-shell'));
    rerender(workOrChat('chat'));
    fireEvent.click(screen.getByRole('button', { name: 'Open profile' }));
    expect(screen.getByRole('complementary')).toHaveTextContent('Test Artist');
  });

  it('registers the preview and hydrates only when its profile changes', () => {
    const mode = vi.spyOn(env, 'IS_E2E', 'get').mockReturnValue(true);
    mockSearchParams = new URLSearchParams('panel=profile');
    mockPreviewPanelState.isOpen = true;
    const chat = (data: DashboardData) => (
      <DashboardDataProvider value={data}>
        <ChatPageClient />
      </DashboardDataProvider>
    );
    const hydrated = () => mockSetPreviewData.mock.calls.at(-1)?.[0]?.(null);
    try {
      const { rerender } = fastRender(chat(dashboardDataWithoutProfile));
      expect(hydrated()).toMatchObject({ username: 'e2e-chat-smoke' });
      mockSetPreviewData.mockClear();
      rerender(chat(dashboardDataWithoutProfile));
      expect(mockSetPreviewData).not.toHaveBeenCalled();
      rerender(chat(baseDashboardData));
      expect(hydrated()).toMatchObject({ username: 'testartist' });
      expect(hasRegisteredRightPanel()).toBe(true);
    } finally {
      mode.mockRestore();
    }
  });

  it('keeps the inactive profile drawer registered while its preview is closed', () => {
    mockPreviewPanelState.isOpen = false;

    renderChatPage();

    expect(hasRegisteredRightPanel()).toBe(true);
    const panel = mockUseRegisterRightPanel.mock.calls.at(-1)?.[0];
    fastRender(panel as React.ReactElement);
    expect(screen.getByTestId('chat-profile-preview-rail')).toHaveAttribute(
      'data-shell-profile-only',
      'true'
    );
    expect(mockPreviewPanelState.isOpen).toBe(false);
    expect(mockOpenPreviewPanel).not.toHaveBeenCalled();
  });

  it('preserves profile panel deep-link hydration and opens the panel from the query param', () => {
    mockSearchParams = new URLSearchParams('panel=profile');
    mockPreviewPanelState.isOpen = false;
    // Desktop viewport: the deep link opens the overlay rail.
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('1024'),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));

    const { rerender } = renderChatPage();

    expect(mockOpenPreviewPanel).toHaveBeenCalledTimes(1);

    mockPreviewPanelState.isOpen = true;
    rerender(
      <DashboardDataProvider value={baseDashboardData}>
        <ChatPageClient />
      </DashboardDataProvider>
    );

    expect(hasRegisteredRightPanel()).toBe(true);
  });

  it('keeps the chat rail closed for a mobile deep link until its next explicit action', () => {
    mockSearchParams = new URLSearchParams('panel=profile');
    mockPreviewPanelState.isOpen = false;
    // Below lg the rail presents as a full-screen modal sheet, so the
    // deep link must not auto-open it (JOV-7150).
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));

    renderChatPage();

    expect(mockOpenPreviewPanel).not.toHaveBeenCalled();
  });

  it('cleans up header actions on unmount', () => {
    const { unmount } = renderChatPage('conv-123');

    mockSetHeaderActions.mockClear();

    unmount();

    expect(mockSetHeaderActions).toHaveBeenCalledWith(null);
  });

  it('shows retry state when no profile data is available', () => {
    const { container } = fastRender(
      <DashboardDataProvider value={dashboardDataWithoutProfile}>
        <ChatPageClient />
      </DashboardDataProvider>
    );

    // Should show retry state, not JovieChat
    expect(container.querySelector('[data-testid="jovie-chat"]')).toBeNull();
    expect(container.textContent).toContain(
      'We hit a problem loading your profile. Please retry in a moment.'
    );
    expect(screen.getByTestId('chat-profile-error-state').tagName).toBe(
      'OUTPUT'
    );
    const retryButton = Array.from(container.querySelectorAll('button')).find(
      button => button.textContent?.trim() === 'Try again'
    );
    expect(retryButton).toBeDefined();
    expect(mockSentryAddBreadcrumb).toHaveBeenCalled();
  });

  it('uses the first creator profile when selectedProfile is temporarily null', () => {
    const dataWithoutSelection: DashboardData = {
      ...baseDashboardData,
      selectedProfile: null,
    };

    const { getByTestId, container } = fastRender(
      <DashboardDataProvider value={dataWithoutSelection}>
        <ChatPageClient />
      </DashboardDataProvider>
    );

    const chat = getByTestId('jovie-chat');
    expect(chat.getAttribute('data-profile-id')).toBe('profile-1');
    expect(container.textContent).not.toContain(
      'Finishing your dashboard setup…'
    );
  });

  it('shows load failed message when dashboard load error exists', () => {
    const dataWithoutProfile: DashboardData = {
      ...baseDashboardData,
      creatorProfiles: [],
      selectedProfile: null,
      dashboardLoadError: {
        stage: 'core_fetch',
        message: 'DB timeout',
        code: 'QUERY_TIMEOUT',
        errorType: 'QueryTimeoutError',
      },
    };

    const { container } = fastRender(
      <DashboardDataProvider value={dataWithoutProfile}>
        <ChatPageClient />
      </DashboardDataProvider>
    );

    expect(container.textContent).toContain(
      'We hit a problem loading your profile. Please retry in a moment.'
    );
    expect(mockSentryCaptureMessage).toHaveBeenCalledWith(
      'Chat selectedProfile missing due to dashboard load failure',
      expect.any(Object)
    );
  });

  it('announces welcome chat bootstrap progress without changing layout', async () => {
    mockSearchParams = new URLSearchParams('from=onboarding');
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>(() => {}))
    );

    renderChatPage();

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Starting your onboarding chat.'
    );
  });

  it('does not show a destructive toast after welcome chat bootstrap retries exhaust', async () => {
    vi.useFakeTimers();
    mockSearchParams = new URLSearchParams('from=onboarding');
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response(null, {
            status: 503,
            statusText: 'Service Unavailable',
          })
        )
      )
    );

    renderChatPage();

    // 1500 + 3000 + 5000ms retry delays, plus buffer for fetch microtasks.
    await vi.advanceTimersByTimeAsync(10_000);
    await vi.runOnlyPendingTimersAsync();

    expect(mockErrorNotification).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps /app/chat on Jovie and omits chatMode when not entitled', () => {
    globalThis.sessionStorage.setItem('jovie:founder-door', 'ovie');
    const { getByTestId } = renderChatPage();
    expect(getByTestId('jovie-chat').getAttribute('data-chat-mode')).toBe('');
  });

  it('passes chatMode ov after an entitled founder-door toggle', () => {
    function ToggleDoor() {
      const { toggle } = useFounderDoor();
      return (
        <button type='button' onClick={toggle}>
          toggle-door
        </button>
      );
    }

    const { getByTestId, getByRole } = fastRender(
      <DashboardDataProvider value={{ ...baseDashboardData, isAdmin: true }}>
        <FounderDoorProvider>
          <ToggleDoor />
          <ChatPageClient />
        </FounderDoorProvider>
      </DashboardDataProvider>
    );

    expect(getByTestId('jovie-chat').getAttribute('data-chat-mode')).toBe('');
    fireEvent.click(getByRole('button', { name: 'toggle-door' }));
    expect(getByTestId('jovie-chat').getAttribute('data-chat-mode')).toBe('ov');
  });
});
