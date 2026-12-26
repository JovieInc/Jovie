import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ComponentProps, ReactElement, ReactNode } from 'react';
import React from 'react';
import { vi } from 'vitest';
import type { DashboardData } from '@/app/app/(shell)/dashboard/actions/dashboard-data';
import { DashboardDataProvider } from '@/app/app/(shell)/dashboard/DashboardDataContext';
import { SidebarProvider } from '@/components/organisms/sidebar';
import { APP_ROUTES } from '@/constants/routes';
import { HeaderActionsProvider } from '@/contexts/HeaderActionsContext';
import { DashboardNav } from '@/features/dashboard/dashboard-nav';
import { AppFlagProvider } from '@/lib/flags/client';
import { APP_FLAG_DEFAULTS, type AppFlagSnapshot } from '@/lib/flags/contracts';

import { queryKeys } from '@/lib/queries/keys';

type ChatConversationsQueryOptions = {
  readonly limit?: number;
  readonly enabled?: boolean;
};

export const mockUsePathname = vi.fn<() => string>(() => APP_ROUTES.CHAT);
export const mockUseSearchParams = vi.fn<() => URLSearchParams>(
  () => new URLSearchParams()
);
export const mockUseChatConversationsQuery = vi.fn(
  (_options?: ChatConversationsQueryOptions) => ({
    data: undefined,
  })
);
export const mockToastInfo = vi.fn();
export const mockShowPendingShell = vi.fn();
export const mockClearPendingShell = vi.fn();
export const mockRouterPush = vi.fn();
export const mockOpenPreviewPanel = vi.fn();
export const mockTogglePreviewPanel = vi.fn();
export const mockStartNavigationTelemetry = vi.fn();
export const mockTrackNavigationImpressions = vi.fn();

vi.mock('next/navigation', () => ({
  usePathname: () => mockUsePathname(),
  useSearchParams: () => mockUseSearchParams(),
  useParams: () => ({}),
  useRouter: () => ({
    push: (...args: unknown[]) => mockRouterPush(...args),
    replace: vi.fn(),
    back: vi.fn(),
  }),
}));

vi.mock('sonner', () => ({
  toast: {
    info: (...args: unknown[]) => mockToastInfo(...args),
  },
}));

vi.mock('@/lib/queries/useChatConversationsQuery', () => ({
  useChatConversationsQuery: (options?: ChatConversationsQueryOptions) =>
    mockUseChatConversationsQuery(options),
}));

vi.mock('@/lib/queries/useChatMutations', () => ({
  useDeleteConversationMutation: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
  }),
}));

vi.mock('@/app/app/(shell)/dashboard/PreviewPanelContext', () => ({
  usePreviewPanelState: () => ({
    isOpen: false,
    open: (...args: unknown[]) => mockOpenPreviewPanel(...args),
    close: vi.fn(),
    toggle: (...args: unknown[]) => mockTogglePreviewPanel(...args),
  }),
  usePreviewPanelData: () => ({
    data: null,
  }),
  usePreviewPanel: () => ({
    isOpen: false,
    activeTab: null,
    data: null,
    open: (...args: unknown[]) => mockOpenPreviewPanel(...args),
    close: vi.fn(),
    toggle: (...args: unknown[]) => mockTogglePreviewPanel(...args),
  }),
}));

vi.mock('@/components/organisms/PendingShellContext', () => ({
  usePendingShell: () => ({
    clearPendingShell: (...args: unknown[]) => mockClearPendingShell(...args),
    pendingShellRoute: null,
    showPendingShell: (...args: unknown[]) => mockShowPendingShell(...args),
  }),
}));

vi.mock('@/lib/hooks/useNotifications', () => ({
  useNotifications: () => ({ success: vi.fn(), error: vi.fn() }),
}));

vi.mock('@/lib/tracking/navigation-telemetry', () => ({
  NAVIGATION_DROP_OFF_MS: 10_000,
  navigationInputMethodFromClick: (detail: number) =>
    detail === 0 ? 'keyboard' : 'pointer',
  startNavigationTelemetry: (...args: unknown[]) =>
    mockStartNavigationTelemetry(...args),
  trackNavigationImpressions: (...args: unknown[]) =>
    mockTrackNavigationImpressions(...args),
}));

vi.mock('@/hooks/useClipboard', () => ({
  useClipboard: () => ({
    copy: vi.fn(),
    isSuccess: false,
  }),
}));

vi.mock('@/lib/queries/useReleasesQuery', () => ({
  useReleasesQuery: () => ({ data: undefined, isLoading: false }),
}));

vi.mock('@jovie/ui', async () => {
  const actual = await vi.importActual<typeof import('@jovie/ui')>('@jovie/ui');

  return {
    ...actual,
    Tooltip: ({ children }: { children: React.ReactNode }) =>
      React.createElement(React.Fragment, {}, children),
    TooltipTrigger: ({ children }: { children: React.ReactNode }) =>
      React.createElement(React.Fragment, {}, children),
    TooltipContent: ({ children }: { children: React.ReactNode }) =>
      React.createElement(React.Fragment, {}, children),
    TooltipProvider: ({ children }: { children: React.ReactNode }) =>
      React.createElement(React.Fragment, {}, children),
  };
});

const baseDashboardData: DashboardData = {
  user: { id: 'user_123' },
  creatorProfiles: [],
  selectedProfile: null,
  needsOnboarding: false,
  sidebarCollapsed: false,
  hasSocialLinks: false,
  hasMusicLinks: false,
  isAdmin: false,
  tippingStats: {
    tipClicks: 0,
    qrTipClicks: 0,
    linkTipClicks: 0,
    tipsSubmitted: 0,
    totalReceivedCents: 0,
    monthReceivedCents: 0,
  },
  profileCompletion: {
    percentage: 0,
    completedCount: 0,
    totalCount: 6,
    steps: [],
    profileIsLive: false,
  },
};

type RenderDashboardNavFn = (ui: ReactElement) => ReturnType<typeof render>;

export function resetDashboardNavTestMocks() {
  localStorage.clear();
  mockUsePathname.mockReset();
  mockUsePathname.mockReturnValue(APP_ROUTES.CHAT);
  mockUseSearchParams.mockReset();
  mockUseSearchParams.mockReturnValue(new URLSearchParams());
  mockUseChatConversationsQuery.mockReset();
  mockUseChatConversationsQuery.mockReturnValue({ data: undefined });
  mockToastInfo.mockReset();
  mockShowPendingShell.mockReset();
  mockClearPendingShell.mockReset();
  mockRouterPush.mockReset();
  mockOpenPreviewPanel.mockReset();
  mockTogglePreviewPanel.mockReset();
  mockStartNavigationTelemetry.mockReset();
  mockTrackNavigationImpressions.mockReset();
}

export function renderDashboardNav({
  renderFn = render,
  overrides = {},
  waitingTaskCount,
  sidebarProps = {},
  appFlags = {},
  navChildren = null,
  headerOwnsInbox = false,
  penRail = false,
  workspace = 'customer',
  children = null,
}: Readonly<{
  renderFn?: RenderDashboardNavFn;
  overrides?: Partial<DashboardData>;
  waitingTaskCount?: number;
  sidebarProps?: ComponentProps<typeof SidebarProvider>;
  appFlags?: Partial<AppFlagSnapshot>;
  navChildren?: ReactNode;
  headerOwnsInbox?: boolean;
  penRail?: boolean;
  workspace?: 'customer' | 'ov';
  children?: ReactNode;
}>) {
  const value: DashboardData = { ...baseDashboardData, ...overrides };

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  if (waitingTaskCount !== undefined && value.selectedProfile) {
    queryClient.setQueryData(
      [...queryKeys.tasks.stats(value.selectedProfile.id), null],
      { waitingTaskCount }
    );
  }

  return renderFn(
    <QueryClientProvider client={queryClient}>
      <AppFlagProvider initialFlags={{ ...APP_FLAG_DEFAULTS, ...appFlags }}>
        <DashboardDataProvider value={value}>
          <SidebarProvider {...sidebarProps}>
            <HeaderActionsProvider>
              <DashboardNav
                headerOwnsInbox={headerOwnsInbox}
                penRail={penRail}
                workspace={workspace}
              >
                {navChildren}
              </DashboardNav>
            </HeaderActionsProvider>
            {children}
          </SidebarProvider>
        </DashboardDataProvider>
      </AppFlagProvider>
    </QueryClientProvider>
  );
}
