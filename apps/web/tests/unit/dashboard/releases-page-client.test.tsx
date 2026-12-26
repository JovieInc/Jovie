/**
 * ReleaseCatalogPageClient Tests
 * @critical — Client-first releases page with TanStack Query cache
 */
import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

// Mock dashboard context
const mockProfile = {
  id: 'profile-1',
  isPublic: true,
  spotifyId: 'sp-123',
  appleMusicId: null,
  settings: {},
};

vi.mock('@/app/app/(shell)/dashboard/DashboardDataContext', () => ({
  DashboardDataContext: {
    Provider: ({ children }: { children: React.ReactNode }) => children,
    Consumer: () => null,
    displayName: 'DashboardDataContext',
  },
  useDashboardData: () => ({ selectedProfile: mockProfile }),
}));

vi.mock('@/lib/flags/client', () => ({
  useAppFlag: () => false,
}));

vi.mock(
  '@/components/features/dashboard/organisms/release-provider-matrix/shell-releases/ShellReleasesView',
  () => ({
    ShellReleasesView: (props: Record<string, unknown>) => (
      <div
        data-testid='releases-experience'
        data-public={(props.releases as { isPublicLink?: boolean }[])
          .map(r => String(r.isPublicLink))
          .join(',')}
        data-count={String((props.releases as unknown[])?.length ?? 0)}
        data-spotify-connected={String(props.spotifyConnected)}
      >
        Releases
      </div>
    ),
  })
);

// Mock query hook — default: loaded with empty data
const mockQueryResult = {
  data: [] as unknown[],
  isLoading: false,
  dataUpdatedAt: 0,
  isError: false,
  refetch: vi.fn().mockResolvedValue(undefined),
  error: undefined as Error | undefined,
};

const capturedPageErrorState = {
  props: null as Record<string, unknown> | null,
};

function getCapturedPageErrorStateProps() {
  return capturedPageErrorState.props;
}

vi.mock('@/lib/queries/useReleasesQuery', () => ({
  useReleasesQuery: () => mockQueryResult,
}));

vi.mock('@/features/feedback/PageErrorState', () => ({
  PageErrorState: (props: Record<string, unknown>) => {
    capturedPageErrorState.props = props;
    return <div data-testid='page-error'>{String(props.message ?? '')}</div>;
  },
}));

vi.mock('@/app/app/(shell)/dashboard/releases/config', () => ({
  primaryProviderKeys: ['spotify'],
  providerConfig: {},
}));

vi.mock('@/app/app/(shell)/releases/loading', () => ({
  ReleaseTableSkeleton: () => (
    <div data-testid='release-skeleton'>Loading...</div>
  ),
}));

import { ReleaseCatalogPageClient } from '@/app/app/(shell)/dashboard/releases/ReleaseCatalogPageClient';

describe('@critical ReleaseCatalogPageClient', () => {
  it('shows skeleton when loading with no cached data', () => {
    mockQueryResult.data = undefined as unknown as unknown[];
    mockQueryResult.isLoading = true;
    mockQueryResult.isError = false;

    render(<ReleaseCatalogPageClient view='list' />);
    expect(screen.getByTestId('release-skeleton')).toHaveTextContent(
      'Loading...'
    );

    // Reset
    mockQueryResult.data = [];
    mockQueryResult.isLoading = false;
  });

  it('shows PageErrorState when query errors', () => {
    mockQueryResult.data = undefined as unknown as unknown[];
    mockQueryResult.isLoading = false;
    mockQueryResult.isError = true;
    mockQueryResult.error = new Error('load failed');
    capturedPageErrorState.props = null;

    render(<ReleaseCatalogPageClient view='list' />);
    expect(screen.getByTestId('page-error')).toHaveTextContent(
      'Nothing is lost. Jovie is trying again.'
    );
    const errorStateProps = getCapturedPageErrorStateProps();
    expect(errorStateProps).toMatchObject({
      title: "Your releases didn't load",
      actionLabel: 'Try Now',
    });
    expect(typeof errorStateProps?.onRetry).toBe('function');

    mockQueryResult.refetch.mockClear();
    (errorStateProps?.onRetry as (() => void) | undefined)?.();
    expect(mockQueryResult.refetch).toHaveBeenCalledTimes(1);

    // Reset
    mockQueryResult.isError = false;
    mockQueryResult.data = [];
    mockQueryResult.error = undefined;
  });

  it('retries a failed read, reports the previous count and cancels on unmount', () => {
    vi.useFakeTimers();
    try {
      mockQueryResult.data = [{ id: 'r1' }];
      mockQueryResult.dataUpdatedAt = Date.now() - 240000;
      mockQueryResult.refetch.mockClear();
      const { rerender, unmount } = render(
        <ReleaseCatalogPageClient view='list' />
      );
      mockQueryResult.data = undefined as unknown as unknown[];
      mockQueryResult.isError = true;
      rerender(<ReleaseCatalogPageClient view='list' />);
      expect(
        screen.getByText('Last seen 4 minutes ago: 1 release')
      ).toBeVisible();
      vi.advanceTimersByTime(30000);
      expect(mockQueryResult.refetch).toHaveBeenCalledOnce();
      unmount();
      vi.advanceTimersByTime(60000);
      expect(mockQueryResult.refetch).toHaveBeenCalledOnce();
    } finally {
      mockQueryResult.data = [];
      mockQueryResult.dataUpdatedAt = 0;
      mockQueryResult.isError = false;
      vi.useRealTimers();
    }
  });

  it('renders ReleasesExperience when data loaded', async () => {
    mockQueryResult.data = [{ id: 'r1' }, { id: 'r2' }] as unknown[];
    mockQueryResult.isLoading = false;
    mockQueryResult.isError = false;

    render(<ReleaseCatalogPageClient view='list' />);
    const exp = await waitFor(() => screen.getByTestId('releases-experience'));
    expect(exp).toHaveTextContent('Releases');
    expect(exp.getAttribute('data-count')).toBe('2');

    // Reset
    mockQueryResult.data = [];
  });

  it('allows tracking only for a visible, approved release', () => {
    mockQueryResult.data = ['a', 'b', 'c'].map(id => ({
      id,
      artworkUrl: '/cover.png',
      releaseDate: '2020-01-01',
      providers: [{ url: 'https://example.org' }],
    }));
    render(
      <ReleaseCatalogPageClient
        view='list'
        approvalStatusByAssetId={{ a: 'approved', b: 'approved' }}
        profileVisibilityByAssetId={{ a: 'visible', b: 'hidden', c: 'visible' }}
      />
    );
    expect(screen.getByTestId('releases-experience')).toHaveAttribute(
      'data-public',
      'true,false,false'
    );
    mockQueryResult.data = [];
  });

  it('renders ReleasesExperience with empty array when no releases', () => {
    mockQueryResult.data = [];
    mockQueryResult.isLoading = false;
    mockQueryResult.isError = false;

    render(<ReleaseCatalogPageClient view='list' />);
    const exp = screen.getByTestId('releases-experience');
    expect(exp.getAttribute('data-count')).toBe('0');
  });

  it('derives spotifyConnected from selectedProfile.spotifyId', () => {
    // spotifyId is 'sp-123' in mockProfile → spotifyConnected = true
    // This is verified by the component passing it to ReleasesExperience
    mockQueryResult.data = [];
    render(<ReleaseCatalogPageClient view='list' />);
    expect(screen.getByTestId('releases-experience')).toHaveAttribute(
      'data-spotify-connected',
      'true'
    );
  });

  it('keeps cached releases visible when a background refetch errors', () => {
    mockQueryResult.data = [{ id: 'r1' }] as unknown[];
    mockQueryResult.isLoading = false;
    mockQueryResult.isError = true;
    mockQueryResult.error = new Error('background refetch failed');

    render(<ReleaseCatalogPageClient view='list' />);
    expect(screen.getByTestId('releases-experience')).toHaveAttribute(
      'data-count',
      '1'
    );

    mockQueryResult.data = [];
    mockQueryResult.isError = false;
    mockQueryResult.error = undefined;
  });
});
