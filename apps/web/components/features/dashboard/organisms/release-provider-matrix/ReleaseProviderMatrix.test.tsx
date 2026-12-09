import { TooltipProvider } from '@jovie/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import * as React from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  primaryProviderKeys,
  providerConfig as releaseProviderConfig,
} from '@/app/app/(shell)/dashboard/releases/config';
import { HeaderActionsProvider } from '@/contexts/HeaderActionsContext';
import { RightPanelProvider } from '@/contexts/RightPanelContext';
import { expectNoA11yViolations } from '@/tests/utils/a11y';

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    prefetch: vi.fn(),
  }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/app/dashboard/releases',
}));

vi.mock('@/contexts/TableMetaContext', () => ({
  useTableMeta: () => ({
    tableMeta: { rowCount: null, toggle: null, rightPanelWidth: null },
    setTableMeta: vi.fn(),
  }),
}));

vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
    dismiss: vi.fn(),
  }),
}));

vi.mock('@/lib/error-tracking', () => ({ captureError: vi.fn() }));
vi.mock('@/lib/chat/open-chat-with-prompt', () => ({
  openChatWithPrompt: vi.fn(),
}));

const syncMutate = vi.fn();
const pendingMutation = () => ({ mutate: vi.fn(), isPending: false });
const pendingAsyncMutation = () => ({
  mutateAsync: vi.fn(),
  isPending: false,
});

vi.mock('@/lib/queries', () => ({
  useSaveProviderOverrideMutation: pendingMutation,
  useResetProviderOverrideMutation: pendingMutation,
  useSyncReleasesFromSpotifyMutation: () => ({
    mutate: syncMutate,
    isPending: false,
  }),
  useRefreshReleaseMutation: pendingMutation,
  useRescanIsrcLinksMutation: pendingMutation,
  useSaveCanvasStatusMutation: pendingAsyncMutation,
  useSavePrimaryIsrcMutation: pendingAsyncMutation,
  useSaveReleaseMetadataMutation: pendingAsyncMutation,
  useSaveReleaseStatusMutation: pendingMutation,
  useSaveReleaseLyricsMutation: pendingAsyncMutation,
  useSaveReleaseTargetPlaylistsMutation: pendingAsyncMutation,
  useFormatReleaseLyricsMutation: pendingAsyncMutation,
  usePlanGate: () => ({
    isLoading: false,
    smartLinksLimit: null,
    isPro: true,
    canCreateManualReleases: true,
    canGenerateReleasePlans: false,
    canEditSmartLinks: true,
    canAccessFutureReleases: true,
  }),
  QueryErrorBoundary: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));

vi.mock('@/app/app/(shell)/dashboard/releases/task-actions', () => ({
  instantiateReleaseTasks: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/app/app/(shell)/dashboard/releases/catalog-task-actions', () => ({
  instantiateReleaseTasksFromCatalog: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/app/app/(shell)/dashboard/releases/actions', () => ({
  connectAppleMusicArtist: vi.fn(),
  revertReleaseArtwork: vi.fn(),
}));

vi.mock('@/features/dashboard/atoms/DashboardHeaderActionButton', () => ({
  DashboardHeaderActionButton: ({
    label,
    onClick,
  }: {
    label: string;
    onClick?: () => void;
  }) => (
    <button type='button' onClick={onClick}>
      {label}
    </button>
  ),
  DASHBOARD_HEADER_ACTION_TEXT_BUTTON_CLASS: '',
  DASHBOARD_HEADER_ACTION_TEXT_BUTTON_ACTIVE_CLASS: '',
  DASHBOARD_HEADER_ACTION_ICON_BUTTON_CLASS: '',
  DASHBOARD_HEADER_ACTION_ICON_BUTTON_ACTIVE_CLASS: '',
}));

vi.mock('@/features/dashboard/atoms/DashboardHeaderActionGroup', () => ({
  DashboardHeaderActionGroup: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

vi.mock(
  '@/features/dashboard/organisms/release-provider-matrix/NewReleaseHeaderAction',
  () => ({ NewReleaseHeaderAction: () => null })
);

vi.mock(
  '@/features/dashboard/organisms/release-provider-matrix/ReleaseTable',
  () => ({
    ReleaseTable: ({
      releases,
      onEdit,
    }: {
      releases: Array<{ id: string; title?: string }>;
      onEdit?: (release: { id: string; title?: string }) => void;
    }) => (
      <div data-testid='release-table'>
        {releases.map(release => (
          <button
            key={release.id}
            type='button'
            data-testid={`edit-release-${release.id}`}
            onClick={() => onEdit?.(release)}
          >
            edit-{release.id}
          </button>
        ))}
      </div>
    ),
  })
);

vi.mock(
  '@/features/dashboard/organisms/release-provider-matrix/ReleaseTableSubheader',
  () => ({
    ReleaseTableSubheader: () => <div data-testid='release-subheader' />,
    DEFAULT_RELEASE_FILTERS: { releaseTypes: [], popularity: [], labels: [] },
  })
);

vi.mock(
  '@/features/dashboard/organisms/release-provider-matrix/ReleasesEmptyState',
  () => ({
    ReleasesEmptyState: () => (
      <div data-testid='releases-empty-state'>No Releases Yet</div>
    ),
  })
);

vi.mock(
  '@/features/dashboard/organisms/release-provider-matrix/SpotifyConnectDialog',
  () => ({ SpotifyConnectDialog: () => null })
);
vi.mock(
  '@/features/dashboard/organisms/release-provider-matrix/AppleMusicSyncBanner',
  () => ({ AppleMusicSyncBanner: () => null })
);
vi.mock(
  '@/features/dashboard/organisms/release-provider-matrix/SmartLinkGateBanner',
  () => ({ SmartLinkGateBanner: () => null })
);
vi.mock(
  '@/features/dashboard/organisms/release-provider-matrix/ImportProgressBanner',
  () => ({ ImportProgressBanner: () => null })
);
vi.mock(
  '@/features/dashboard/organisms/release-provider-matrix/ReleasePlanWizard',
  () => ({ ReleasePlanWizard: () => null })
);
vi.mock(
  '@/features/dashboard/organisms/release-provider-matrix/AddReleaseSidebar',
  () => ({ AddReleaseSidebar: () => null })
);
vi.mock(
  '@/features/dashboard/organisms/release-provider-matrix/hooks/useReleaseTablePreferences',
  () => ({
    useReleaseTablePreferences: () => ({
      columnVisibility: {},
      rowHeight: 'default',
      availableColumns: [],
      onColumnVisibilityChange: vi.fn(),
      resetToDefaults: vi.fn(),
      groupByYear: false,
      onGroupByYearChange: vi.fn(),
    }),
  })
);
vi.mock(
  '@/features/dashboard/organisms/release-provider-matrix/hooks/useReleaseFilterCounts',
  () => ({ getPopularityLevel: () => null })
);
vi.mock('@/components/organisms/release-sidebar', () => ({
  ReleaseSidebar: ({ release }: { release: { id: string } | null }) =>
    release ? <div data-testid='release-sidebar'>{release.id}</div> : null,
  TrackSidebar: () => null,
}));
vi.mock('@/components/organisms/artist-search-palette', () => ({
  ArtistSearchCommandPalette: () => null,
}));

const { ReleaseProviderMatrix } = await import('./ReleaseProviderMatrix');

function makeRelease(id = 'release-1') {
  return {
    id,
    profileId: 'profile-1',
    title: `Test Release ${id}`,
    slug: `test-release-${id}`,
    smartLinkPath: `/r/test-release-${id}`,
    releaseType: 'single' as const,
    isExplicit: false,
    totalTracks: 1,
    providers: [
      {
        key: 'spotify' as const,
        url: 'https://open.spotify.com/album/abc',
        source: 'ingested' as const,
        updatedAt: '2024-01-01',
        label: 'Spotify',
        path: '/spotify',
        isPrimary: true,
      },
    ],
  };
}

function renderMatrix(releases = [makeRelease()]) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <HeaderActionsProvider>
          <RightPanelProvider>
            <ReleaseProviderMatrix
              releases={releases}
              providerConfig={releaseProviderConfig}
              primaryProviders={primaryProviderKeys}
              spotifyConnected
            />
          </RightPanelProvider>
        </HeaderActionsProvider>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

describe('ReleaseProviderMatrix certificate', () => {
  it('renders release rows and keeps the matrix axe-clean', async () => {
    const { container } = renderMatrix([makeRelease(), makeRelease('two')]);

    expect(await screen.findByTestId('release-table')).toBeInTheDocument();
    expect(screen.getByTestId('edit-release-two')).toBeInTheDocument();

    await expectNoA11yViolations(container);
  });

  it('syncs from the connected empty state on click', async () => {
    const { container } = renderMatrix([]);
    const user = userEvent.setup();

    expect(
      await screen.findByTestId('release-table-shell')
    ).toBeInTheDocument();
    await user.click(screen.getByTestId('sync-spotify-empty-state'));

    expect(syncMutate).toHaveBeenCalled();
    // The page heading that orders this h3 lives in the dashboard shell, which
    // this component test does not render.
    await expectNoA11yViolations(container, {
      rules: { 'heading-order': { enabled: false } },
    });
  });
});
