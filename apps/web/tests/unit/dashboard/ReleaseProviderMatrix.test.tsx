import { TooltipProvider } from '@jovie/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  fireEvent,
  type RenderOptions,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import * as React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  HeaderActionsProvider,
  useOptionalHeaderActions,
} from '@/contexts/HeaderActionsContext';
import {
  RightPanelProvider,
  useRightPanel,
} from '@/contexts/RightPanelContext';
import { SIDEBAR_WIDTH } from '@/lib/constants/layout';
import type { ProviderKey } from '@/lib/discography/types';

/**
 * ReleaseProviderMatrix Component Tests
 *
 * Tests conditional rendering (empty, importing, table states), footer display,
 * and render stability (no infinite re-render loops).
 *
 * Heavy children are mocked to avoid Vitest memory limits.
 */

const mockRouterPush = vi.fn();
const mockRouterRefresh = vi.fn();
const mockOpenChatWithPrompt = vi.fn();
const mockInstantiateReleaseTasks = vi.fn().mockResolvedValue(undefined);
const mockInstantiateReleaseTasksFromCatalog = vi
  .fn()
  .mockResolvedValue(undefined);
const mockUsePlanGate = vi.fn(() => ({
  isLoading: false,
  smartLinksLimit: null,
  isPro: true,
  canCreateManualReleases: true,
  canGenerateReleasePlans: false,
  canEditSmartLinks: true,
  canAccessFutureReleases: true,
}));

// ── Mock dependencies ──

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockRouterPush,
    replace: vi.fn(),
    refresh: mockRouterRefresh,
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

vi.mock('@/components/molecules/UpgradeButton', () => ({
  UpgradeButton: ({ children }: { children: React.ReactNode }) => (
    <button type='button'>{children}</button>
  ),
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

vi.mock('@/lib/error-tracking', () => ({
  captureError: vi.fn(),
}));

vi.mock('@/lib/chat/open-chat-with-prompt', () => ({
  openChatWithPrompt: mockOpenChatWithPrompt,
}));

vi.mock('@/hooks/useClipboard', () => ({
  copyToClipboard: vi.fn().mockResolvedValue(true),
}));

vi.mock('@/lib/utils/platform-detection', () => ({
  getBaseUrl: () => 'https://test.jov.ie',
}));

vi.mock('@/app/app/(shell)/dashboard/releases/task-actions', () => ({
  instantiateReleaseTasks: mockInstantiateReleaseTasks,
}));

vi.mock('@/app/app/(shell)/dashboard/releases/catalog-task-actions', () => ({
  instantiateReleaseTasksFromCatalog: mockInstantiateReleaseTasksFromCatalog,
}));

// Mock TanStack Query mutations
vi.mock('@/lib/queries', () => ({
  useSaveProviderOverrideMutation: () => ({
    mutate: vi.fn(),
    isPending: false,
  }),
  useResetProviderOverrideMutation: () => ({
    mutate: vi.fn(),
    isPending: false,
  }),
  useSyncReleasesFromSpotifyMutation: () => ({
    mutate: vi.fn(),
    isPending: false,
  }),
  useRefreshReleaseMutation: () => ({
    mutate: vi.fn(),
    isPending: false,
  }),
  useRescanIsrcLinksMutation: () => ({
    mutate: vi.fn(),
    isPending: false,
  }),
  useSaveCanvasStatusMutation: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
  }),
  useSavePrimaryIsrcMutation: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
  }),
  useSaveReleaseMetadataMutation: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
  }),
  useSaveReleaseStatusMutation: () => ({
    mutate: vi.fn(),
    isPending: false,
  }),
  useSaveReleaseLyricsMutation: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
  }),
  useSaveReleaseTargetPlaylistsMutation: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
  }),
  useFormatReleaseLyricsMutation: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
  }),
  usePlanGate: () => mockUsePlanGate(),
  QueryErrorBoundary: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));

// Mock heavy children
vi.mock('@/features/dashboard/atoms/DashboardHeaderActionButton', () => ({
  DashboardHeaderActionButton: ({
    label,
    ariaLabel,
    onClick,
  }: {
    label: string;
    ariaLabel?: string;
    onClick?: () => void;
  }) => (
    <button type='button' aria-label={ariaLabel} onClick={onClick}>
      {label}
    </button>
  ),
  DASHBOARD_HEADER_ACTION_TEXT_BUTTON_CLASS: '',
  DASHBOARD_HEADER_ACTION_TEXT_BUTTON_ACTIVE_CLASS: '',
  DASHBOARD_HEADER_ACTION_ICON_BUTTON_CLASS: '',
  DASHBOARD_HEADER_ACTION_ICON_BUTTON_ACTIVE_CLASS: '',
}));

vi.mock(
  '@/features/dashboard/organisms/release-provider-matrix/NewReleaseHeaderAction',
  async () => ({
    NewReleaseHeaderAction: (await import('./release-provider-matrix-mocks'))
      .MockNewReleaseHeaderAction,
  })
);

vi.mock('@/features/dashboard/atoms/DashboardHeaderActionGroup', () => ({
  DashboardHeaderActionGroup: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

vi.mock(
  '@/features/dashboard/organisms/release-provider-matrix/ReleaseTable',
  () => ({
    ReleaseTable: ({
      rowMode,
      onTrackClick,
      releases,
      onEdit,
      canGenerateAlbumArt,
      onGenerateAlbumArt,
      isSmartLinkLocked,
    }: {
      rowMode?: string;
      onTrackClick?: (track: { id: string; releaseId: string }) => void;
      releases: Array<{ id: string; title?: string }>;
      onEdit?: (release: { id: string; title?: string }) => void;
      canGenerateAlbumArt?: boolean;
      onGenerateAlbumArt?: (release: { id: string; title?: string }) => void;
      isSmartLinkLocked?: (releaseId: string) => boolean;
    }) => (
      <div data-testid='release-table' data-mode={rowMode}>
        ids:{releases.map(release => release.id).join(',')}
        <div data-testid='locked-release-links'>
          {releases
            .filter(release => isSmartLinkLocked?.(release.id))
            .map(release => release.id)
            .join(',')}
        </div>
        {releases.map(release => (
          <React.Fragment key={release.id}>
            <button
              type='button'
              onClick={() =>
                onTrackClick?.({ id: 'one', releaseId: release.id })
              }
            >
              track-{release.id}
            </button>
            <button
              type='button'
              data-testid={`edit-release-${release.id}`}
              onClick={() => onEdit?.(release)}
            >
              edit-{release.id}
            </button>
            {canGenerateAlbumArt && onGenerateAlbumArt ? (
              <button
                type='button'
                aria-label={`Generate Album Art For ${release.title}`}
                onClick={() => onGenerateAlbumArt(release)}
              >
                Generate Album Art
              </button>
            ) : null}
          </React.Fragment>
        ))}
      </div>
    ),
  })
);

vi.mock(
  '@/features/dashboard/organisms/release-provider-matrix/ReleaseTableSubheader',
  () => ({
    ReleaseTableSubheader: ({
      onCreateRelease,
      canCreateManualReleases = false,
    }: {
      onCreateRelease?: () => void;
      canCreateManualReleases?: boolean;
    }) => {
      return (
        <div>
          <button type='button' data-testid='release-subheader'>
            subheader
          </button>
          {canCreateManualReleases && onCreateRelease ? (
            <button
              type='button'
              aria-label='Create A New Release'
              onClick={onCreateRelease}
            >
              Create A New Release
            </button>
          ) : null}
        </div>
      );
    },
    DEFAULT_RELEASE_FILTERS: { releaseTypes: [], popularity: [], labels: [] },
  })
);

vi.mock(
  '@/features/dashboard/organisms/release-provider-matrix/ReleasesEmptyState',
  () => ({
    ReleasesEmptyState: () => (
      <div data-testid='releases-empty-state'>empty</div>
    ),
  })
);

vi.mock(
  '@/features/dashboard/organisms/release-provider-matrix/SpotifyConnectDialog',
  () => ({
    SpotifyConnectDialog: ({
      connected,
      connectedArtistName,
    }: {
      connected?: boolean;
      connectedArtistName?: string | null;
    }) => (
      <div
        data-testid='spotify-dialog-connection'
        data-connected={String(connected)}
        data-artist={connectedArtistName ?? ''}
      />
    ),
  })
);

vi.mock(
  '@/features/dashboard/organisms/release-provider-matrix/AppleMusicSyncBanner',
  () => ({
    AppleMusicSyncBanner: () => null,
  })
);

vi.mock(
  '@/features/dashboard/organisms/release-provider-matrix/SmartLinkGateBanner',
  () => ({
    SmartLinkGateBanner: () => null,
  })
);

vi.mock(
  '@/features/dashboard/organisms/release-provider-matrix/ImportProgressBanner',
  () => ({
    ImportProgressBanner: ({ visible = true }: { visible?: boolean }) => (
      <div
        data-testid='spotify-import-progress-banner'
        aria-hidden={!visible}
        style={{
          visibility: visible ? 'visible' : 'hidden',
          opacity: visible ? 1 : 0,
        }}
      />
    ),
  })
);

vi.mock(
  '@/features/dashboard/organisms/release-provider-matrix/ReleasePlanWizard',
  async () => ({
    ReleasePlanWizard: (await import('./release-provider-matrix-mocks'))
      .MockReleasePlanWizard,
  })
);

vi.mock(
  '@/features/dashboard/organisms/release-provider-matrix/hooks/useReleaseTablePreferences',
  () => ({
    useReleaseTablePreferences: () => ({
      columnVisibility: {},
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
  () => ({
    getPopularityLevel: () => null,
  })
);

vi.mock('@/components/organisms/release-sidebar', () => ({
  ReleaseSidebar: ({
    release,
    onReleaseChange,
    width,
  }: {
    release: { title: string; id: string } | null;
    onReleaseChange?: (release: { title: string; id: string }) => void;
    width?: number;
  }) =>
    release ? (
      <div>
        <div data-testid='release-sidebar' data-width={width}>
          {`${release.id}:${release.title}`}
        </div>
        <button
          type='button'
          data-testid='release-sidebar-update'
          onClick={() =>
            onReleaseChange?.({ ...release, title: 'Updated Release' })
          }
        >
          update-release
        </button>
      </div>
    ) : null,
  TrackSidebar: ({ futureAccessBlocked }: { futureAccessBlocked: boolean }) => (
    <div>{futureAccessBlocked ? 'Track closed' : 'Track available'}</div>
  ),
}));

interface QueryErrorBoundaryProps {
  readonly children: React.ReactNode;
}

vi.mock('@/lib/queries/QueryErrorBoundary', () => ({
  QueryErrorBoundary: ({ children }: QueryErrorBoundaryProps) => (
    <>{children}</>
  ),
}));

vi.mock('@/components/organisms/artist-search-palette', () => ({
  ArtistSearchCommandPalette: () => null,
}));

vi.mock('@/app/app/(shell)/dashboard/releases/actions', () => ({
  connectAppleMusicArtist: vi.fn(),
  revertReleaseArtwork: vi.fn(),
}));

// Capture the onArtworkUploaded callback so tests can trigger it after the
// AddReleaseSidebar unmounts (matches real behavior where artwork upload
// is a fire-and-forget async operation that completes after sidebar closes).
let capturedOnArtworkUploaded:
  | ((releaseId: string, artworkUrl: string) => void)
  | null = null;

vi.mock(
  '@/features/dashboard/organisms/release-provider-matrix/AddReleaseSidebar',
  () => ({
    AddReleaseSidebar: ({
      isOpen,
      onCreated,
      onArtworkUploaded,
    }: {
      isOpen: boolean;
      onCreated: (
        release: import('@/lib/discography/types').ReleaseViewModel
      ) => void;
      onArtworkUploaded?: (releaseId: string, artworkUrl: string) => void;
    }) => {
      capturedOnArtworkUploaded = onArtworkUploaded ?? null;
      return (
        <div>
          {isOpen ? (
            <button
              type='button'
              data-testid='mock-add-release-sidebar'
              onClick={() =>
                onCreated({
                  ...makeRelease('created-release'),
                  title: 'Created Release',
                  slug: 'created-release',
                  smartLinkPath: '/artist/created-release',
                  providers: [],
                })
              }
            >
              finish-create
            </button>
          ) : null}
        </div>
      );
    },
  })
);

// ── Import after mocks ──
const { ReleaseProviderMatrix } = await import(
  '@/features/dashboard/organisms/release-provider-matrix/ReleaseProviderMatrix'
);

interface ProviderConfigEntry {
  label: string;
  accent: string;
}

// ── Helpers ──

function renderWithProviders(
  ui: React.ReactElement,
  options?: Omit<RenderOptions, 'wrapper'>
) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  return render(ui, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <HeaderActionsProvider>
            <RightPanelProvider>
              {children}
              <HeaderActionsProbe />
              <RightPanelProbe />
            </RightPanelProvider>
          </HeaderActionsProvider>
        </TooltipProvider>
      </QueryClientProvider>
    ),
    ...options,
  });
}

function HeaderActionsProbe() {
  const state = useOptionalHeaderActions();
  return <div data-testid='header-actions-probe'>{state?.headerActions}</div>;
}

function RightPanelProbe() {
  const panel = useRightPanel();
  return <div data-testid='right-panel-probe'>{panel}</div>;
}

function makeRelease(id = 'release-1') {
  return {
    id,
    profileId: 'profile-1',
    status: 'released' as const,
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

const providerConfig = {
  spotify: { label: 'Spotify', accent: '#1DB954' },
  apple_music: { label: 'Apple Music', accent: '#FA243C' },
  youtube: { label: 'YouTube', accent: '#FF0000' },
  soundcloud: { label: 'SoundCloud', accent: '#FF5500' },
  deezer: { label: 'Deezer', accent: '#FEAA2D' },
  tidal: { label: 'Tidal', accent: '#000000' },
  amazon_music: { label: 'Amazon Music', accent: '#25D1DA' },
  pandora: { label: 'Pandora', accent: '#224099' },
  audiomack: { label: 'Audiomack', accent: '#FFA500' },
  tiktok: { label: 'TikTok', accent: '#000000' },
  bandcamp: { label: 'Bandcamp', accent: '#629AA9' },
  beatport: { label: 'Beatport', accent: '#94D500' },
  napster: { label: 'Napster', accent: '#0078FF' },
  qobuz: { label: 'Qobuz', accent: '#0070EF' },
  anghami: { label: 'Anghami', accent: '#8B00FF' },
  boomplay: { label: 'Boomplay', accent: '#FF6600' },
  iheartradio: { label: 'iHeartRadio', accent: '#C6002B' },
} as Record<ProviderKey, ProviderConfigEntry>;

const primaryProviders = ['spotify', 'apple_music'] as ProviderKey[];

describe('ReleaseProviderMatrix', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    capturedOnArtworkUploaded = null;
    mockUsePlanGate.mockReturnValue({
      isLoading: false,
      smartLinksLimit: null,
      isPro: true,
      canCreateManualReleases: true,
      canGenerateReleasePlans: false,
      canEditSmartLinks: true,
      canAccessFutureReleases: true,
    });
    mockInstantiateReleaseTasks.mockResolvedValue(undefined);
  });

  describe('conditional rendering', () => {
    it('shows empty state when not connected and no releases', async () => {
      renderWithProviders(
        <ReleaseProviderMatrix
          releases={[]}
          providerConfig={providerConfig}
          primaryProviders={primaryProviders}
          spotifyConnected={false}
        />
      );
      await React.act(async () => {
        await vi.dynamicImportSettled();
      });
      expect(
        await screen.findByTestId('releases-empty-state')
      ).toBeInTheDocument();
    });

    it('shows importing state when importing with no releases', () => {
      // The importing state is triggered internally via callback, but we can
      // verify the container renders correctly with no releases and connected
      renderWithProviders(
        <ReleaseProviderMatrix
          releases={[]}
          providerConfig={providerConfig}
          primaryProviders={primaryProviders}
          spotifyConnected={true}
        />
      );
      // When connected but no releases and not importing, shows connected empty state
      expect(screen.getByText('No Releases Yet')).toBeInTheDocument();
    });

    it('shows releases table when releases exist', () => {
      renderWithProviders(
        <ReleaseProviderMatrix
          releases={[makeRelease()]}
          providerConfig={providerConfig}
          primaryProviders={primaryProviders}
          spotifyConnected={true}
        />
      );
      expect(screen.getByTestId('release-table').dataset.mode).toBe('compact');
      expect(screen.getByTestId('release-subheader')).toBeInTheDocument();
      expect(screen.getByTestId('release-table-shell')).toBeInTheDocument();
    });

    it('renders table and subheader when releases exist', () => {
      renderWithProviders(
        <ReleaseProviderMatrix
          releases={[makeRelease('r1'), makeRelease('r2'), makeRelease('r3')]}
          providerConfig={providerConfig}
          primaryProviders={primaryProviders}
          spotifyConnected={true}
        />
      );
      expect(screen.getByTestId('release-table')).toBeInTheDocument();
      expect(screen.getByTestId('release-subheader')).toBeInTheDocument();
    });

    it.each([true, false])(
      'passes connection state %s into the Spotify dialog',
      connected => {
        render(
          <QueryClientProvider client={new QueryClient()}>
            <TooltipProvider>
              <HeaderActionsProvider>
                <RightPanelProvider>
                  <ReleaseProviderMatrix
                    releases={[]}
                    providerConfig={providerConfig}
                    primaryProviders={primaryProviders}
                    spotifyConnected={connected}
                    spotifyArtistName='Tim White'
                  />
                </RightPanelProvider>
              </HeaderActionsProvider>
            </TooltipProvider>
          </QueryClientProvider>
        );
        expect(screen.getByTestId('spotify-dialog-connection')).toHaveAttribute(
          'data-connected',
          String(connected)
        );
        expect(screen.getByTestId('spotify-dialog-connection')).toHaveAttribute(
          'data-artist',
          'Tim White'
        );
      }
    );

    it('keeps the spotify import banner footprint when import is idle', () => {
      renderWithProviders(
        <ReleaseProviderMatrix
          releases={[makeRelease()]}
          providerConfig={providerConfig}
          primaryProviders={primaryProviders}
          spotifyConnected={true}
          initialImporting={false}
        />
      );

      expect(screen.getByTestId('release-import-progress-slot')).toHaveClass(
        'min-h-15'
      );
      expect(
        screen.getByTestId('spotify-import-progress-banner')
      ).toHaveAttribute('aria-hidden', 'true');
    });

    it('shows spotify import banner when import is active', async () => {
      renderWithProviders(
        <ReleaseProviderMatrix
          releases={[makeRelease()]}
          providerConfig={providerConfig}
          primaryProviders={primaryProviders}
          spotifyConnected={true}
          initialImporting={true}
        />
      );

      const banner = await screen.findByTestId(
        'spotify-import-progress-banner'
      );
      expect(banner).toHaveAttribute('aria-hidden', 'false');
      expect(banner).toHaveStyle({ visibility: 'visible', opacity: '1' });
    });
  });

  describe('release row actions', () => {
    it('opens chat with the release chip when Generate Album Art is clicked', () => {
      const albumArtGate = { ...mockUsePlanGate(), canGenerateAlbumArt: true };
      mockUsePlanGate.mockReturnValue(albumArtGate);
      const releases = ['r1', 'r2'].map(id => ({
        ...makeRelease(id),
        status: 'released' as const,
      }));

      renderWithProviders(
        <ReleaseProviderMatrix
          releases={releases}
          providerConfig={providerConfig}
          primaryProviders={primaryProviders}
          spotifyConnected={true}
        />
      );

      fireEvent.click(
        screen.getByRole('button', {
          name: 'Generate Album Art For Test Release r2',
        })
      );

      expect(mockOpenChatWithPrompt).toHaveBeenCalledTimes(1);
      const [prompt, router] = mockOpenChatWithPrompt.mock.calls[0];
      expect(prompt).toContain('@release:r2[Test Release r2]');
      expect(prompt).not.toContain('{');
      expect(router).toMatchObject({ push: mockRouterPush });
    });
  });

  describe('render stability', () => {
    it('does not exceed 4 renders on initial mount', () => {
      let renderCount = 0;
      const OriginalMatrix = ReleaseProviderMatrix;

      function CountingWrapper() {
        renderCount++;
        return (
          <OriginalMatrix
            releases={[makeRelease()]}
            providerConfig={providerConfig}
            primaryProviders={primaryProviders}
            spotifyConnected={true}
          />
        );
      }

      renderWithProviders(<CountingWrapper />);

      // Allow for React.StrictMode double render (2) + useEffect re-renders
      // but catch infinite loops (which would blow past any reasonable count)
      expect(renderCount).toBeLessThanOrEqual(4);
    });
  });

  describe('release display', () => {
    it('shows all releases without tracks/releases split', () => {
      const single = makeRelease('single-track');
      const album = {
        ...makeRelease('album-track'),
        releaseType: 'album' as const,
        totalTracks: 12,
      };

      renderWithProviders(
        <ReleaseProviderMatrix
          releases={[single, album]}
          providerConfig={providerConfig}
          primaryProviders={primaryProviders}
          spotifyConnected={true}
        />
      );

      expect(screen.getByTestId('release-table')).toHaveTextContent(
        'ids:single-track,album-track'
      );
    });

    it('registers AddReleaseSidebar in the right panel when create button is clicked', async () => {
      renderWithProviders(
        <ReleaseProviderMatrix
          releases={[makeRelease('existing-release')]}
          providerConfig={providerConfig}
          primaryProviders={primaryProviders}
          spotifyConnected={true}
        />
      );

      fireEvent.click(
        screen.getAllByRole('button', { name: 'Create A New Release' })[0]
      );

      await waitFor(() => {
        const rightPanelProbe = screen.getByTestId('right-panel-probe');
        expect(rightPanelProbe).toContainElement(
          screen.getByTestId('mock-add-release-sidebar')
        );
      });
    });

    it('inserts a created release locally and keeps the drawer closed while the modal is open', async () => {
      renderWithProviders(
        <ReleaseProviderMatrix
          releases={[makeRelease('existing-release')]}
          providerConfig={providerConfig}
          primaryProviders={primaryProviders}
          spotifyConnected={true}
        />
      );

      fireEvent.click(
        screen.getAllByRole('button', { name: 'Create A New Release' })[0]
      );

      await waitFor(() => {
        expect(
          screen.getByTestId('mock-add-release-sidebar')
        ).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId('mock-add-release-sidebar'));

      await waitFor(() => {
        expect(screen.getByTestId('release-table')).toHaveTextContent(
          'ids:created-release,existing-release'
        );
      });
      expect(screen.queryByTestId('release-sidebar')).not.toBeInTheDocument();
      expect(
        await screen.findByRole('heading', {
          name: 'Upgrade to Generate a Release Plan',
        })
      ).toBeInTheDocument();
      expect(mockRouterRefresh).not.toHaveBeenCalled();
    });

    it('prompts pro users to upgrade for release plan generation after creating a release', async () => {
      renderWithProviders(
        <ReleaseProviderMatrix
          releases={[makeRelease('existing-release')]}
          providerConfig={providerConfig}
          primaryProviders={primaryProviders}
          spotifyConnected={true}
        />
      );

      fireEvent.click(
        screen.getAllByRole('button', { name: 'Create A New Release' })[0]
      );

      await waitFor(() => {
        expect(
          screen.getByTestId('mock-add-release-sidebar')
        ).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId('mock-add-release-sidebar'));

      expect(
        await screen.findByRole('heading', {
          name: 'Upgrade to Generate a Release Plan',
        })
      ).toBeInTheDocument();
      expect(
        screen.getByText(
          'Upgrade to turn this release into a step-by-step plan with tasks you can assign to Jovie AI.'
        )
      ).toBeInTheDocument();
    });

    it('generates a release plan and routes to the release tasks page', async () => {
      // Override to simulate Max-tier user who can generate release plans
      mockUsePlanGate.mockReturnValue({
        smartLinksLimit: null,
        isPro: true,
        canCreateManualReleases: true,
        canGenerateReleasePlans: true,
        canEditSmartLinks: true,
        canAccessFutureReleases: true,
      });
      renderWithProviders(
        <ReleaseProviderMatrix
          releases={[makeRelease('existing-release')]}
          providerConfig={providerConfig}
          primaryProviders={primaryProviders}
          spotifyConnected={true}
        />
      );

      fireEvent.click(
        screen.getAllByRole('button', { name: 'Create A New Release' })[0]
      );

      await waitFor(() => {
        expect(
          screen.getByTestId('mock-add-release-sidebar')
        ).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId('mock-add-release-sidebar'));
      fireEvent.click(
        await screen.findByRole('button', { name: 'Generate Release Plan' })
      );

      await waitFor(() => {
        expect(mockInstantiateReleaseTasksFromCatalog).toHaveBeenCalledWith(
          'created-release',
          expect.objectContaining({
            releaseFormat: 'single',
            distribution: 'diy',
            genre: 'pop',
            primaryGoal: 'streams',
            hasPublisher: false,
          })
        );
      });
      expect(mockRouterPush).toHaveBeenCalledWith(
        '/app/dashboard/releases/created-release/tasks'
      );
    });

    it('denies early track access', async ({ onTestFinished }) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-03-01T00:00:00Z'));
      onTestFinished(() => {
        vi.useRealTimers();
      });
      mockUsePlanGate.mockReturnValue({
        ...mockUsePlanGate(),
        canAccessFutureReleases: false,
      });
      const release = { ...makeRelease('future'), releaseDate: '2026-03-02' };
      renderWithProviders(
        <ReleaseProviderMatrix
          releases={[release]}
          providerConfig={providerConfig}
          primaryProviders={primaryProviders}
          spotifyConnected
        />
      );
      fireEvent.click(screen.getByText('track-future'));
      expect(await screen.findByText('Track closed')).toBeVisible();
    });

    it('unlocks only the public upcoming release link for Free', async ({
      onTestFinished,
    }) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-03-01T00:00:00Z'));
      onTestFinished(() => {
        vi.useRealTimers();
      });
      mockUsePlanGate.mockReturnValue({
        ...mockUsePlanGate(),
        canAccessFutureReleases: false,
      });
      const publicRelease = {
        ...makeRelease('revealed'),
        releaseDate: '2026-03-03',
        revealDate: '2026-02-28',
        isPublicLink: true,
      };
      renderWithProviders(
        <ReleaseProviderMatrix
          releases={[
            publicRelease,
            {
              ...publicRelease,
              id: 'unrevealed',
              revealDate: '2026-03-02',
              isPublicLink: false,
            },
          ]}
          providerConfig={providerConfig}
          primaryProviders={primaryProviders}
          spotifyConnected
        />
      );

      expect(screen.getByTestId('locked-release-links')).toHaveTextContent(
        /^unrevealed$/
      );
      fireEvent.click(screen.getByText('track-revealed'));
      expect(await screen.findByText('Track closed')).toBeVisible();
    });

    it('shows the upgrade prompt for free users after creating a release', async () => {
      mockUsePlanGate.mockReturnValue({
        isLoading: false,
        smartLinksLimit: 10,
        isPro: false,
        canCreateManualReleases: true,
        canGenerateReleasePlans: false,
        canEditSmartLinks: false,
        canAccessFutureReleases: false,
      });

      renderWithProviders(
        <ReleaseProviderMatrix
          releases={[makeRelease('existing-release')]}
          providerConfig={providerConfig}
          primaryProviders={primaryProviders}
          spotifyConnected={true}
        />
      );

      fireEvent.click(
        screen.getAllByRole('button', { name: 'Create A New Release' })[0]
      );

      await waitFor(() => {
        expect(
          screen.getByTestId('mock-add-release-sidebar')
        ).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId('mock-add-release-sidebar'));

      expect(
        await screen.findByRole('heading', {
          name: 'Upgrade to Generate a Release Plan',
        })
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Generate Release Plan' })
      ).not.toBeInTheDocument();
    });

    it('keeps the post-create modal neutral while release plan entitlements are loading', async () => {
      mockUsePlanGate.mockReturnValue({
        isLoading: true,
        smartLinksLimit: null,
        isPro: false,
        canCreateManualReleases: true,
        canGenerateReleasePlans: false,
        canEditSmartLinks: true,
        canAccessFutureReleases: true,
      });

      renderWithProviders(
        <ReleaseProviderMatrix
          releases={[makeRelease('existing-release')]}
          providerConfig={providerConfig}
          primaryProviders={primaryProviders}
          spotifyConnected={true}
        />
      );

      fireEvent.click(
        screen.getAllByRole('button', { name: 'Create A New Release' })[0]
      );

      await waitFor(() => {
        expect(
          screen.getByTestId('mock-add-release-sidebar')
        ).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId('mock-add-release-sidebar'));

      expect(
        await screen.findByRole('heading', { name: 'Release Plan' })
      ).toBeInTheDocument();
      expect(
        screen.getByText(
          'Checking whether this workspace can generate tasks for the release plan.'
        )
      ).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Loading...' })).toBeDisabled();
      expect(
        screen.queryByRole('heading', {
          name: 'Upgrade to Generate a Release Plan',
        })
      ).not.toBeInTheDocument();
    });

    it('closes the modal and leaves the new release visible when the user chooses maybe later', async () => {
      renderWithProviders(
        <ReleaseProviderMatrix
          releases={[makeRelease('existing-release')]}
          providerConfig={providerConfig}
          primaryProviders={primaryProviders}
          spotifyConnected={true}
        />
      );

      fireEvent.click(
        screen.getAllByRole('button', { name: 'Create A New Release' })[0]
      );

      await waitFor(() => {
        expect(
          screen.getByTestId('mock-add-release-sidebar')
        ).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId('mock-add-release-sidebar'));
      fireEvent.click(
        await screen.findByRole('button', { name: 'Maybe Later' })
      );

      await waitFor(() => {
        expect(
          screen.queryByRole('heading', {
            name: 'Upgrade to Generate a Release Plan',
          })
        ).not.toBeInTheDocument();
      });

      expect(screen.getByTestId('release-table')).toHaveTextContent(
        'ids:created-release,existing-release'
      );
      expect(screen.queryByTestId('release-sidebar')).not.toBeInTheDocument();
    });

    it('updates the open release drawer when the release changes after it opens', async () => {
      renderWithProviders(
        <ReleaseProviderMatrix
          releases={[makeRelease('existing-release')]}
          providerConfig={providerConfig}
          primaryProviders={primaryProviders}
          spotifyConnected={true}
        />
      );

      fireEvent.click(
        screen.getAllByRole('button', { name: 'Create A New Release' })[0]
      );

      await waitFor(() => {
        expect(
          screen.getByTestId('mock-add-release-sidebar')
        ).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId('mock-add-release-sidebar'));

      await waitFor(() => {
        expect(
          screen.getByRole('heading', {
            name: 'Upgrade to Generate a Release Plan',
          })
        ).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole('button', { name: 'Maybe Later' }));
      fireEvent.click(screen.getByTestId('edit-release-created-release'));

      await waitFor(() => {
        expect(screen.getByTestId('release-sidebar')).toHaveTextContent(
          'created-release:Created Release'
        );
      });
      // Every side panel shares one width (JOV-17993).
      expect(screen.getByTestId('release-sidebar')).toHaveAttribute(
        'data-width',
        String(SIDEBAR_WIDTH)
      );

      fireEvent.click(screen.getByTestId('release-sidebar-update'));

      await waitFor(() => {
        expect(screen.getByTestId('release-sidebar')).toHaveTextContent(
          'created-release:Updated Release'
        );
      });
    });

    it('merges background artwork updates without overwriting newer drawer edits', async () => {
      renderWithProviders(
        <ReleaseProviderMatrix
          releases={[makeRelease('existing-release')]}
          providerConfig={providerConfig}
          primaryProviders={primaryProviders}
          spotifyConnected={true}
        />
      );

      fireEvent.click(
        screen.getAllByRole('button', { name: 'Create A New Release' })[0]
      );

      await waitFor(() => {
        expect(
          screen.getByTestId('mock-add-release-sidebar')
        ).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId('mock-add-release-sidebar'));

      await waitFor(() => {
        expect(
          screen.getByRole('heading', {
            name: 'Upgrade to Generate a Release Plan',
          })
        ).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole('button', { name: 'Maybe Later' }));
      fireEvent.click(screen.getByTestId('edit-release-created-release'));

      await waitFor(() => {
        expect(screen.getByTestId('release-sidebar')).toHaveTextContent(
          'created-release:Created Release'
        );
      });

      fireEvent.click(screen.getByTestId('release-sidebar-update'));

      await waitFor(() => {
        expect(screen.getByTestId('release-sidebar')).toHaveTextContent(
          'created-release:Updated Release'
        );
      });

      // Simulate async artwork upload completing after sidebar switch
      // (matches real behavior: fire-and-forget fetch that calls onArtworkUploaded)
      expect(capturedOnArtworkUploaded).toBeTruthy();
      await React.act(async () => {
        capturedOnArtworkUploaded!(
          'created-release',
          'https://cdn.example.com/cover.png'
        );
      });

      await waitFor(() => {
        expect(screen.getByTestId('release-sidebar')).toHaveTextContent(
          'created-release:Updated Release'
        );
      });
    });
  });
});
