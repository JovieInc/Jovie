import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import { ProfileContactSidebar } from '@/features/dashboard/organisms/profile-contact-sidebar/ProfileContactSidebar';

const mockState = vi.hoisted(() => ({
  close: vi.fn(),
  previewLoading: false,
  push: vi.fn(),
  replace: vi.fn(),
  setPreviewData: vi.fn(),
  previewData: {
    username: 'paper-satellites',
    displayName: 'Paper Satellites',
    avatarUrl: null,
    bio: 'Bio',
    genres: ['pop'],
    location: 'Los Angeles, CA',
    hometown: 'New Brunswick, NJ',
    activeSinceYear: 2019,
    links: [],
    profilePath: '/paper-satellites',
    dspConnections: {
      spotify: {
        connected: true,
        artistName: 'Paper Satellites',
      },
      appleMusic: {
        connected: false,
        artistName: null,
      },
    },
  },
}));

vi.mock('next/navigation', () => ({
  usePathname: () => '/app/dashboard/profile',
  useRouter: () => ({
    push: mockState.push,
    replace: mockState.replace,
  }),
  useSearchParams: () => ({
    get: () => null,
    toString: () => '',
  }),
}));

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock('@/app/app/(shell)/dashboard/DashboardDataContext', () => ({
  DashboardDataContext: {
    Provider: ({ children }: { children: React.ReactNode }) => children,
    Consumer: () => null,
    displayName: 'DashboardDataContext',
  },
  useDashboardData: () => ({
    selectedProfile: {
      id: 'profile-1',
      usernameNormalized: 'paper-satellites',
      isPublic: true,
      settings: {},
    },
  }),
}));

vi.mock('@/app/app/(shell)/dashboard/PreviewPanelContext', () => ({
  usePreviewPanelState: () => ({
    isOpen: true,
    close: mockState.close,
  }),
  usePreviewPanelData: () => ({
    previewData: mockState.previewLoading ? null : mockState.previewData,
    setPreviewData: mockState.setPreviewData,
  }),
}));

vi.mock('@/components/organisms/profile-sidebar/ProfileSidebarHeader', () => ({
  useProfileHeaderParts: () => ({
    overflowActions: [],
  }),
}));

vi.mock('@/lib/queries/useSongBio', () => ({ useSongBio: () => null }));

vi.mock('@/lib/queries', () => ({
  useDeletePressPhotoMutation: () => ({
    mutateAsync: vi.fn(),
  }),
  useDashboardAnalyticsQuery: () => ({
    data: {
      profile_views: 0,
      total_clicks: 0,
    },
    isLoading: false,
    isFetching: false,
    isError: false,
  }),
  useDspMatchesQuery: () => ({
    data: [],
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  }),
  usePressPhotosQuery: () => ({
    data: [],
  }),
  usePressPhotoUploadMutation: () => ({
    mutateAsync: vi.fn(),
  }),
  useProfileMonetizationSummary: () => ({
    data: null,
  }),
  useProfileSaveMutation: () => ({
    mutate: vi.fn(),
  }),
  useRemoveSocialLinkMutation: () => ({
    mutate: vi.fn(),
  }),
}));

vi.mock('@/features/dashboard/organisms/dsp-matches/hooks', () => ({
  useDspMatchActions: () => ({
    confirmMatch: vi.fn(),
    rejectMatch: vi.fn(),
    isMatchConfirming: () => false,
    isMatchRejecting: () => false,
  }),
}));

describe('ProfileContactSidebar scroll contract', () => {
  beforeEach(() => {
    mockState.close.mockReset();
    mockState.previewLoading = false;
    mockState.push.mockReset();
  });

  it('uses a compact read-only summary instead of mounting the phone preview', () => {
    render(<ProfileContactSidebar />);

    expect(screen.getByTestId('profile-preview-summary')).toBeInTheDocument();
    expect(
      screen.getByTestId('profile-preview-entity-header')
    ).toHaveTextContent('Paper Satellites');
    expect(screen.getByTestId('profile-preview-summary')).toHaveClass(
      'min-h-0',
      'overflow-x-hidden',
      'overflow-y-auto'
    );
    expect(
      screen.getByTestId('profile-smart-link-control')
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Manage In Profile' })
    ).toBeInTheDocument();
    expect(screen.queryByText('Your Live Profile')).toBeNull();
  });

  it('fills the scrolling summary with stats and profile details, not dead space', () => {
    render(<ProfileContactSidebar />);

    const summary = screen.getByTestId('profile-preview-summary');
    expect(summary).toContainElement(
      screen.getByTestId('profile-rail-activity')
    );
    expect(screen.getByText('No visits yet.')).toBeInTheDocument();
    const details = screen.getByTestId('profile-rail-details');
    expect(summary).toContainElement(details);
    expect(details).toHaveTextContent('Los Angeles, CA');
    expect(details).toHaveTextContent('2019');
    expect(details).toHaveTextContent('Paper Satellites');
  });

  it('loads on the same inset and box geometry as the summary, so nothing shifts', () => {
    mockState.previewLoading = true;
    const { rerender } = render(<ProfileContactSidebar />);

    const skeleton = screen.getByTestId('profile-preview-summary-skeleton');
    const skeletonClassName = skeleton.className;
    expect(screen.getByTestId('profile-preview-skeleton-avatar')).toHaveClass(
      'size-10',
      'rounded-full'
    );
    expect(
      screen.getByTestId('profile-preview-skeleton-share-row')
    ).toHaveClass('h-8');
    expect(skeleton).toContainElement(
      screen.getByTestId('profile-rail-activity')
    );

    mockState.previewLoading = false;
    rerender(<ProfileContactSidebar />);

    expect(screen.queryByTestId('profile-preview-summary-skeleton')).toBeNull();
    expect(screen.getByTestId('profile-preview-summary').className).toBe(
      skeletonClassName
    );
    expect(
      screen.getByTestId('profile-preview-share-row').parentElement
    ).toHaveClass('space-y-3');
  });

  it.each([false, true])(
    'dismisses the profile drawer with Escape while loading=%s',
    loading => {
      mockState.previewLoading = loading;
      render(<ProfileContactSidebar />);
      fireEvent.keyDown(document, { key: 'Escape' });
      expect(mockState.close).toHaveBeenCalledTimes(1);
    }
  );

  it('hands management off to Profile and closes the rail without a rollout provider', () => {
    render(<ProfileContactSidebar />);

    fireEvent.click(screen.getByRole('button', { name: 'Manage In Profile' }));

    expect(mockState.close).toHaveBeenCalledTimes(1);
    expect(mockState.push).toHaveBeenCalledTimes(1);
    expect(mockState.push).toHaveBeenCalledWith(APP_ROUTES.PRESENCE);
  });
});
