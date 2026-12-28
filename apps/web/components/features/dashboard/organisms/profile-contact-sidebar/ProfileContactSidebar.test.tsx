import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  updateAllowProfilePhotoDownloads,
  updateShowOldReleases,
} from '@/app/app/(shell)/dashboard/actions/creator-profile';
import { FetchError } from '@/lib/queries/fetch';
import { queryKeys } from '@/lib/queries/keys';
import type { DetectedLink } from '@/lib/utils/platform-detection';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { expectFlatState } from '@/tests/utils/flat-state';
import { ProfileContactSidebar } from './ProfileContactSidebar';

type DeferredMutationCall = {
  variables: Record<string, unknown>;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
};

const mockState = vi.hoisted(() => ({
  loadFailed: false,
  initialPreviewData: {
    id: 'profile-1',
    username: 'artist',
    displayName: 'Artist',
    avatarUrl: null,
    bio: 'Original bio',
    genres: ['pop'],
    location: 'Los Angeles, CA',
    hometown: 'Chicago, IL',
    activeSinceYear: 2019,
    profileEditVersion: 1,
    links: [
      {
        id: 'link-a',
        title: 'Alpha',
        url: 'https://alpha.example',
        platform: 'alpha',
        isVisible: true,
        version: 1,
      },
      {
        id: 'link-b',
        title: 'Beta',
        url: 'https://beta.example',
        platform: 'beta',
        isVisible: true,
        version: 1,
      },
      {
        id: 'link-c',
        title: 'Gamma',
        url: 'https://gamma.example',
        platform: 'gamma',
        isVisible: true,
        version: 1,
      },
    ],
    profilePath: '/artist',
    dspConnections: {
      spotify: { connected: false, artistName: null },
      appleMusic: { connected: false, artistName: null },
    },
  },
  profileCalls: [] as DeferredMutationCall[],
  removeCalls: [] as DeferredMutationCall[],
  useRealProfileMutation: false,
  selectedProfileId: 'profile-1',
  previewReady: true,
  isFloating: false,
  routerPush: vi.fn(),
  routerReplace: vi.fn(),
  searchParams: new URLSearchParams(),
  destination: '/app/profiles',
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  usePathname: () => '/app/dashboard/profile',
  useRouter: () => ({
    push: mockState.routerPush,
    replace: mockState.routerReplace,
  }),
  useSearchParams: () => ({
    get: (key: string) => mockState.searchParams.get(key),
    toString: () => mockState.searchParams.toString(),
    has: (key: string) => mockState.searchParams.has(key),
  }),
}));

vi.mock('@/app/app/(shell)/dashboard/DashboardDataContext', () => ({
  useDashboardData: () => ({
    dashboardLoadError: mockState.loadFailed
      ? { message: 'Unavailable' }
      : undefined,
    selectedProfile: {
      id: mockState.selectedProfileId,
      settings: {},
      profileEditVersion: 1,
    },
  }),
}));

vi.mock('@/app/app/(shell)/dashboard/PreviewPanelContext', async () => {
  const React = await vi.importActual<typeof import('react')>('react');
  return {
    usePreviewPanelState: () => ({
      isOpen: true,
      isFloating: mockState.isFloating,
      close: vi.fn(),
    }),
    usePreviewPanelData: () => {
      const [previewData, setPreviewData] = React.useState(() =>
        mockState.previewReady
          ? {
              ...mockState.initialPreviewData,
              genres: [...mockState.initialPreviewData.genres],
              links: mockState.initialPreviewData.links.map(link => ({
                ...link,
              })),
            }
          : null
      );
      return { previewData, setPreviewData };
    },
  };
});

vi.mock('@/components/feedback', () => ({
  toast: {
    success: mockState.toastSuccess,
    error: mockState.toastError,
  },
}));

vi.mock(
  '@/components/molecules/drawer',
  () => import('@/tests/utils/profile-contact-sidebar-drawer-doubles')
);

vi.mock('@/components/organisms/profile-sidebar/ProfileSidebarHeader', () => ({
  useProfileHeaderParts: () => ({ overflowActions: [] }),
}));

vi.mock('./ProfileContactSidebarSections', () => ({
  PROFILE_SUMMARY_CLASSNAME: 'profile-summary-inset',
  ProfileBentoView: ({
    onEditProfile,
    onManageConnections,
  }: {
    onEditProfile: () => void;
    onManageConnections: (destination: string) => void;
  }) => (
    <div>
      <button type='button' onClick={onEditProfile}>
        Edit profile
      </button>
      <button
        type='button'
        onClick={() => onManageConnections(mockState.destination)}
      >
        Manage identity
      </button>
    </div>
  ),
  ProfileSidebarHeaderCard: () => <header>Profile header</header>,
}));

vi.mock(
  '@/app/app/(shell)/dashboard/actions/creator-profile',
  () => import('@/tests/utils/profile-contact-sidebar-editor-doubles')
);
vi.mock(
  './ProfileAboutTab',
  () => import('@/tests/utils/profile-contact-sidebar-editor-doubles')
);
vi.mock(
  './ProfileLinkList',
  () => import('@/tests/utils/profile-contact-sidebar-editor-doubles')
);

const detectedLink: DetectedLink = {
  platform: {
    id: 'delta',
    name: 'Delta',
    category: 'social',
    icon: 'delta',
    color: '#000000',
    placeholder: 'https://delta.example/artist',
  },
  normalizedUrl: 'https://delta.example/artist',
  originalUrl: 'https://delta.example/artist',
  suggestedTitle: 'Delta',
  isValid: true,
};

const detectedAlphaLink: DetectedLink = {
  ...detectedLink,
  platform: {
    ...detectedLink.platform,
    id: 'alpha',
    name: 'Alpha',
  },
  normalizedUrl: 'https://alpha.example/newer',
  originalUrl: 'https://alpha.example/newer',
  suggestedTitle: 'Alpha',
};

vi.mock('./SidebarLinkInput', () => ({
  SidebarLinkInput: ({
    onAdd,
    onSaveLink,
  }: {
    onAdd: (link: DetectedLink) => void;
    onSaveLink: (link: DetectedLink) => Promise<void>;
  }) => (
    <div>
      <button
        type='button'
        onClick={() =>
          void onSaveLink({
            ...detectedLink,
            platform: {
              ...detectedLink.platform,
              id: 'website',
              category: 'websites',
            },
            suggestedTitle: 'Billets',
            normalizedUrl: 'https://tickets.example/',
            originalUrl: 'https://tickets.example',
          })
        }
      >
        Check tickets
      </button>
      <button type='button' onClick={() => onAdd(detectedLink)}>
        Add Delta
      </button>
      <button type='button' onClick={() => onAdd(detectedAlphaLink)}>
        Add Alpha
      </button>
    </div>
  ),
}));

vi.mock('./SuggestedDspMatches', () => ({
  SuggestedDspMatches: () => null,
}));

vi.mock('@/features/dashboard/molecules/ProfilePaySurface', () => ({
  ProfilePaySurface: () => null,
}));

vi.mock('@/features/dashboard/molecules/useEmailSignatureMenuAction', () => ({
  useEmailSignatureMenuAction: () => ({ action: {}, modal: null }),
}));

vi.mock('@/lib/queries', async () => {
  const actual =
    await vi.importActual<typeof import('@/lib/queries')>('@/lib/queries');
  return {
    ...actual,
    useDeletePressPhotoMutation: () => ({ mutateAsync: vi.fn() }),
    useDspMatchesQuery: () => ({ data: [] }),
    usePressPhotosQuery: () => ({ data: [] }),
    usePressPhotoUploadMutation: () => ({ mutateAsync: vi.fn() }),
    useProfileMonetizationSummary: () => ({ data: null }),
    useProfileSaveMutation: (profileId: string | undefined) => {
      if (mockState.useRealProfileMutation) {
        return actual.useProfileSaveMutation(profileId);
      }
      return {
        mutateAsync: (variables: Record<string, unknown>) =>
          new Promise((resolve, reject) => {
            mockState.profileCalls.push({ variables, resolve, reject });
          }),
      };
    },
    useRemoveSocialLinkMutation: () => ({
      mutateAsync: (variables: Record<string, unknown>) =>
        new Promise((resolve, reject) => {
          mockState.removeCalls.push({ variables, resolve, reject });
        }),
    }),
  };
});

vi.mock('@/features/dashboard/organisms/dsp-matches/hooks', () => ({
  useDspMatchActions: () => ({
    confirmMatch: vi.fn(),
    rejectMatch: vi.fn(),
    isMatchConfirming: () => false,
    isMatchRejecting: () => false,
  }),
}));

function renderSidebar(contextOccupied = false) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  queryClient.setQueryData(queryKeys.user.profile(), {
    ...mockState.initialPreviewData,
    id: mockState.selectedProfileId,
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ProfileContactSidebar contextOccupied={contextOccupied} />
    </QueryClientProvider>
  );
}

function renderEditingSidebar() {
  mockState.searchParams = new URLSearchParams();
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  queryClient.setQueryData(queryKeys.user.profile(), {
    ...mockState.initialPreviewData,
    id: mockState.selectedProfileId,
  });
  const renderTree = () => (
    <QueryClientProvider client={queryClient}>
      <ProfileContactSidebar />
    </QueryClientProvider>
  );
  const view = render(renderTree());
  fireEvent.click(screen.getByRole('button', { name: 'Edit profile' }));
  return {
    ...view,
    queryClient,
    switchProfile(profileId: string) {
      mockState.selectedProfileId = profileId;
      view.rerender(renderTree());
    },
  };
}

function openAboutTab() {
  fireEvent.click(screen.getByRole('button', { name: 'About' }));
}

function linkTitles() {
  return within(screen.getByTestId('links'))
    .getAllByTestId(/^link-/)
    .map(link => within(link).getByText(/Alpha|Beta|Gamma|Delta/).textContent);
}

async function resolveProfileCall(
  index: number,
  profileEditVersion: number,
  bio: string | null = 'Original bio'
) {
  await act(async () => {
    mockState.profileCalls[index]?.resolve({
      profile: {
        ...mockState.initialPreviewData,
        bio,
        profileEditVersion,
      },
    });
    await Promise.resolve();
  });
}

async function rejectProfileCall(index: number) {
  await act(async () => {
    mockState.profileCalls[index]?.reject(new Error('save failed'));
    await Promise.resolve();
  });
}

async function resolveRemoveCall(index: number, version = 2) {
  await act(async () => {
    mockState.removeCalls[index]?.resolve({ ok: true, version });
    await Promise.resolve();
  });
}

async function rejectRemoveCall(index: number) {
  await act(async () => {
    mockState.removeCalls[index]?.reject(new Error('remove failed'));
    await Promise.resolve();
  });
}

describe('ProfileContactSidebar a11y', () => {
  beforeEach(() => {
    mockState.profileCalls.length = 0;
    mockState.removeCalls.length = 0;
    mockState.toastSuccess.mockReset();
    mockState.toastError.mockReset();
    mockState.routerReplace.mockReset();
    mockState.useRealProfileMutation = false;
    mockState.isFloating = false;
    mockState.selectedProfileId = 'profile-1';
    mockState.previewReady = true;
    mockState.searchParams = new URLSearchParams();
    vi.unstubAllGlobals();
  });

  it('has no accessibility violations for the skeleton and hydrated rail', async () => {
    mockState.previewReady = false;
    const skeleton = renderSidebar();
    await expectNoA11yViolations(skeleton.container);
    skeleton.unmount();

    mockState.previewReady = true;
    const { container } = renderSidebar();
    await expectNoA11yViolations(container);
  });
});

describe('ProfileContactSidebar optimistic mutation sequencing', () => {
  it.each(['/app/profiles', '/app/settings/profile?tab=music'])(
    'preserves the header destination %s',
    destination => {
      mockState.destination = destination;
      mockState.routerPush.mockClear();
      renderSidebar();
      fireEvent.click(screen.getByRole('button', { name: 'Manage identity' }));
      expect(mockState.routerPush).toHaveBeenCalledWith(destination);
    }
  );
  beforeEach(() => {
    vi.mocked(updateAllowProfilePhotoDownloads).mockClear();
    vi.mocked(updateShowOldReleases).mockClear();
    mockState.profileCalls.length = 0;
    mockState.removeCalls.length = 0;
    mockState.toastSuccess.mockReset();
    mockState.toastError.mockReset();
    mockState.routerReplace.mockReset();
    mockState.useRealProfileMutation = false;
    mockState.isFloating = false;
    mockState.selectedProfileId = 'profile-1';
    mockState.previewReady = true;
    mockState.searchParams = new URLSearchParams();
    vi.unstubAllGlobals();
  });

  it('supplies the owner settings actions to the About editor without crossing their targets', async () => {
    const user = userEvent.setup();
    renderEditingSidebar();
    openAboutTab();

    await user.click(
      screen.getByRole('switch', { name: 'Allow profile photo downloads' })
    );
    expect(updateAllowProfilePhotoDownloads).toHaveBeenCalledExactlyOnceWith(
      true
    );
    expect(updateShowOldReleases).not.toHaveBeenCalled();

    await user.click(screen.getByRole('switch', { name: 'Show old releases' }));
    expect(updateShowOldReleases).toHaveBeenCalledExactlyOnceWith(true);
    expect(updateAllowProfilePhotoDownloads).toHaveBeenCalledTimes(1);
    expect(mockState.profileCalls).toHaveLength(0);
  });

  it('opens the editing tabs from a tab deep link without leaving the read-only summary as the default', () => {
    mockState.searchParams = new URLSearchParams('tab=music');

    renderSidebar();

    expect(
      screen.getByTestId('profile-contact-tabbed-card')
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Edit profile' })
    ).not.toBeInTheDocument();
  });

  it('pushes the route when pinned and floats only a transient preview', () => {
    // Founder call (2026-11-08): an open/pinned rail pushes content; only the
    // hover/focus preview overlays it.
    const view = renderSidebar();
    expect(screen.getByTestId('profile-contact-sidebar')).toHaveAttribute(
      'data-presentation',
      'push'
    );
    view.unmount();
    mockState.isFloating = true;
    renderSidebar();
    expect(screen.getByTestId('profile-contact-sidebar')).toHaveAttribute(
      'data-presentation',
      'overlay'
    );
  });

  it('keeps an occupied chat context column in flow while a passive preview closes', () => {
    mockState.isFloating = true;
    renderSidebar(true);
    expect(screen.getByTestId('profile-contact-sidebar')).toHaveAttribute(
      'data-presentation',
      'push'
    );
  });

  it('exposes a deterministic readiness marker for the open profile rail', () => {
    renderEditingSidebar();

    expect(screen.getByTestId('profile-contact-sidebar')).toBeInTheDocument();
    expect(screen.getByTestId('profile-contact-sidebar')).toHaveAttribute(
      'data-mobile-dismissal',
      'false'
    );
  });

  it('keeps explicit mobile dismissal in the read-only profile preview', () => {
    renderSidebar();
    expect(screen.getByTestId('profile-contact-sidebar')).toHaveAttribute(
      'data-mobile-dismissal',
      'true'
    );
  });

  it.each(['failed', 'stalled'])(
    'offers recovery for a %s profile load',
    status => {
      vi.useFakeTimers();
      mockState.previewReady = false;
      mockState.loadFailed = status === 'failed';
      try {
        renderSidebar();
        if (!mockState.loadFailed) {
          expect(
            screen.getByTestId('profile-contact-sidebar-skeleton')
          ).toBeInTheDocument();
          act(() => {
            vi.advanceTimersByTime(10_000);
          });
        }
        const error = screen.getByRole('alert');
        expectFlatState(error);
        expect(
          within(error).getByRole('button', { name: 'Reload page' })
        ).toBeEnabled();
        expect(
          screen.queryByTestId('profile-contact-sidebar-skeleton')
        ).toBeNull();
      } finally {
        mockState.loadFailed = false;
        vi.useRealTimers();
      }
    }
  );

  it('does not expose content readiness while the profile rail is a skeleton', () => {
    mockState.previewReady = false;

    renderSidebar();
    const rail = screen.getByTestId('profile-contact-sidebar-skeleton');
    expect(rail).toHaveAttribute('id', 'shell-artist-profile-rail');
    expect(rail).toHaveAttribute('data-close-handler', 'present');
    expect(rail).toHaveAttribute('data-mobile-dismissal', 'true');
    expect(
      screen.getByTestId('profile-contact-sidebar-skeleton')
    ).toBeInTheDocument();
    expect(
      screen.getByTestId('profile-preview-summary-skeleton')
    ).toBeInTheDocument();
    expect(screen.queryByTestId('profile-editor-skeleton')).toBeNull();
    expect(screen.queryByTestId('profile-contact-sidebar')).toBeNull();
  });

  it('paints a deferred bio save immediately and exposes a stable live status slot', async () => {
    const user = userEvent.setup();
    renderEditingSidebar();
    openAboutTab();

    const card = screen.getByTestId('profile-contact-tabbed-card');
    const status = screen.getByTestId('profile-rail-mutation-status');
    expect(status).toHaveAttribute('aria-live', 'polite');
    expect(status).toHaveClass('h-7', 'shrink-0', 'overflow-hidden');

    await user.click(screen.getByRole('button', { name: 'Set bio A' }));

    expect(screen.getByTestId('bio-value')).toHaveTextContent('Bio A');
    expect(status).toHaveAttribute('data-state', 'saving');
    expect(mockState.profileCalls).toHaveLength(1);

    await resolveProfileCall(0, 2, 'Bio A');

    expect(status).toHaveAttribute('data-state', 'saved');
    expect(screen.getByTestId('profile-contact-tabbed-card')).toBe(card);
    expect(screen.getByTestId('profile-rail-mutation-status')).toBe(status);
  });

  it('serializes one request at a time and coalesces queued values to the newest intent', async () => {
    const user = userEvent.setup();
    renderEditingSidebar();
    openAboutTab();

    await user.click(screen.getByRole('button', { name: 'Set bio A' }));
    await user.click(screen.getByRole('button', { name: 'Set bio B' }));
    await user.click(screen.getByRole('button', { name: 'Set bio C' }));

    expect(mockState.profileCalls).toHaveLength(1);
    expect(screen.getByTestId('bio-value')).toHaveTextContent('Bio C');

    await resolveProfileCall(0, 2, 'Bio A');
    await waitFor(() => expect(mockState.profileCalls).toHaveLength(2));
    expect(mockState.profileCalls[1]?.variables).toEqual({
      profileId: 'profile-1',
      expectedVersion: 2,
      updates: { bio: 'Bio C' },
    });
    await resolveProfileCall(1, 3, 'Bio C');

    expect(screen.getByTestId('bio-value')).toHaveTextContent('Bio C');
    expect(screen.getByTestId('profile-rail-mutation-status')).toHaveAttribute(
      'data-state',
      'saved'
    );
    expect(mockState.toastError).not.toHaveBeenCalled();
  });

  it('drops an in-flight completion and stale CAS state after switching profiles', async () => {
    const user = userEvent.setup();
    const view = renderEditingSidebar();
    openAboutTab();

    await user.click(screen.getByRole('button', { name: 'Set bio A' }));
    expect(mockState.profileCalls[0]?.variables).toMatchObject({
      profileId: 'profile-1',
      expectedVersion: 1,
    });

    view.switchProfile('profile-2');
    await user.click(screen.getByRole('button', { name: 'Set bio B' }));
    expect(mockState.profileCalls).toHaveLength(1);

    await resolveProfileCall(0, 99, 'Bio A');
    await waitFor(() => expect(mockState.profileCalls).toHaveLength(2));
    expect(mockState.profileCalls[1]?.variables).toEqual({
      profileId: 'profile-2',
      expectedVersion: 1,
      updates: { bio: 'Bio B' },
    });
    expect(screen.getByTestId('bio-value')).toHaveTextContent('Bio B');

    await resolveProfileCall(1, 2, 'Bio B');
    expect(screen.getByTestId('bio-value')).toHaveTextContent('Bio B');
  });

  it('uses real TanStack mutateAsync settlement without a stuck status or stale cache', async () => {
    mockState.useRealProfileMutation = true;
    const requests: Array<{
      body: {
        expectedVersion?: number;
        updates: { bio?: string };
      };
      resolve: (response: Response) => void;
    }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string | URL | Request, init?: RequestInit) => {
        const body = JSON.parse(
          String(init?.body)
        ) as (typeof requests)[number]['body'];
        return new Promise<Response>(resolve => {
          requests.push({ body, resolve });
        });
      })
    );

    const user = userEvent.setup();
    const { queryClient } = renderEditingSidebar();
    openAboutTab();

    await user.click(screen.getByRole('button', { name: 'Set bio A' }));
    await user.click(screen.getByRole('button', { name: 'Set bio B' }));
    await user.click(screen.getByRole('button', { name: 'Set bio C' }));

    expect(requests).toHaveLength(1);
    expect(requests[0]?.body).toEqual({
      profileId: 'profile-1',
      expectedVersion: 1,
      updates: { bio: 'Bio A' },
    });

    await act(async () => {
      requests[0]?.resolve(
        Response.json({
          profile: {
            ...mockState.initialPreviewData,
            bio: 'Bio A',
            profileEditVersion: 2,
          },
        })
      );
      await Promise.resolve();
    });
    await waitFor(() => expect(requests).toHaveLength(2));
    expect(requests[1]?.body).toEqual({
      profileId: 'profile-1',
      expectedVersion: 2,
      updates: { bio: 'Bio C' },
    });

    await act(async () => {
      requests[1]?.resolve(
        Response.json({
          profile: {
            ...mockState.initialPreviewData,
            bio: 'Bio C',
            profileEditVersion: 3,
          },
        })
      );
      await Promise.resolve();
    });

    await waitFor(() =>
      expect(
        screen.getByTestId('profile-rail-mutation-status')
      ).toHaveAttribute('data-state', 'saved')
    );
    expect(screen.getByTestId('bio-value')).toHaveTextContent('Bio C');
    expect(queryClient.getQueryData(queryKeys.user.profile())).toMatchObject({
      bio: 'Bio C',
      profileEditVersion: 3,
    });
  });

  it('advances the profile CAS token after a cross-tab conflict before draining the latest intent', async () => {
    mockState.useRealProfileMutation = true;
    const requests: Array<{
      body: {
        expectedVersion?: number;
        updates: { bio?: string };
      };
      resolve: (response: Response) => void;
    }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string | URL | Request, init?: RequestInit) => {
        const body = JSON.parse(
          String(init?.body)
        ) as (typeof requests)[number]['body'];
        return new Promise<Response>(resolve => {
          requests.push({ body, resolve });
        });
      })
    );
    const user = userEvent.setup();
    const { queryClient } = renderEditingSidebar();
    openAboutTab();

    await user.click(screen.getByRole('button', { name: 'Set bio A' }));
    await user.click(screen.getByRole('button', { name: 'Set bio B' }));
    expect(requests).toHaveLength(1);

    await act(async () => {
      requests[0]?.resolve(
        Response.json(
          {
            error: 'Conflict: Profile has been modified by another request',
            code: 'VERSION_CONFLICT',
            expectedVersion: 1,
            currentVersion: 2,
          },
          { status: 409 }
        )
      );
      await Promise.resolve();
    });
    await waitFor(() => expect(requests).toHaveLength(2));
    expect(requests[1]?.body).toEqual({
      profileId: 'profile-1',
      expectedVersion: 2,
      updates: { bio: 'Bio B' },
    });

    await act(async () => {
      requests[1]?.resolve(
        Response.json({
          profile: {
            ...mockState.initialPreviewData,
            bio: 'Bio B',
            profileEditVersion: 3,
          },
        })
      );
      await Promise.resolve();
    });

    await waitFor(() =>
      expect(
        screen.getByTestId('profile-rail-mutation-status')
      ).toHaveAttribute('data-state', 'saved')
    );
    expect(screen.getByTestId('bio-value')).toHaveTextContent('Bio B');
    expect(queryClient.getQueryData(queryKeys.user.profile())).toMatchObject({
      bio: 'Bio B',
      profileEditVersion: 3,
    });
  });

  it('continues to the newest queued intent when the in-flight save fails', async () => {
    const user = userEvent.setup();
    renderEditingSidebar();
    openAboutTab();

    await user.click(screen.getByRole('button', { name: 'Set bio A' }));
    await user.click(screen.getByRole('button', { name: 'Set bio B' }));
    await rejectProfileCall(0);
    await waitFor(() => expect(mockState.profileCalls).toHaveLength(2));
    await resolveProfileCall(1, 2, 'Bio B');

    expect(screen.getByTestId('bio-value')).toHaveTextContent('Bio B');
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    expect(mockState.toastError).not.toHaveBeenCalled();
  });

  it('returns to the last confirmed value when the newest queued save fails', async () => {
    const user = userEvent.setup();
    renderEditingSidebar();
    openAboutTab();

    await user.click(screen.getByRole('button', { name: 'Set bio A' }));
    await user.click(screen.getByRole('button', { name: 'Set bio B' }));
    await resolveProfileCall(0, 2, 'Bio A');
    await waitFor(() => expect(mockState.profileCalls).toHaveLength(2));
    await rejectProfileCall(1);

    expect(screen.getByTestId('bio-value')).toHaveTextContent('Bio A');
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('retries a conflicted profile save with the authoritative server version', async () => {
    const user = userEvent.setup();
    renderEditingSidebar();
    openAboutTab();

    await user.click(screen.getByRole('button', { name: 'Set bio A' }));
    await act(async () => {
      mockState.profileCalls[0]?.reject(
        new FetchError('Conflict', 409, undefined, {
          code: 'VERSION_CONFLICT',
          currentVersion: 2,
          expectedVersion: 1,
        })
      );
      await Promise.resolve();
    });
    await user.click(screen.getByRole('button', { name: 'Retry' }));

    expect(mockState.profileCalls[1]?.variables).toEqual({
      profileId: 'profile-1',
      expectedVersion: 2,
      updates: { bio: 'Bio A' },
    });
    await resolveProfileCall(1, 3, 'Bio A');
    expect(screen.getByTestId('profile-rail-mutation-status')).toHaveAttribute(
      'data-state',
      'saved'
    );
  });

  it('rolls back only the failed field and retries its intended value', async () => {
    const user = userEvent.setup();
    renderEditingSidebar();
    openAboutTab();

    await user.click(screen.getByRole('button', { name: 'Set bio A' }));
    await user.click(screen.getByRole('button', { name: 'Set location' }));
    await rejectProfileCall(0);
    await waitFor(() => expect(mockState.profileCalls).toHaveLength(2));

    expect(screen.getByTestId('bio-value')).toHaveTextContent('Original bio');
    expect(screen.getByTestId('location-value')).toHaveTextContent(
      'Seattle, WA'
    );
    expect(screen.getByTestId('profile-rail-mutation-status')).toHaveAttribute(
      'data-state',
      'error'
    );

    await user.click(screen.getByRole('button', { name: 'Retry' }));

    expect(screen.getByTestId('bio-value')).toHaveTextContent('Bio A');
    expect(mockState.profileCalls).toHaveLength(2);
    await resolveProfileCall(1, 2);
    await waitFor(() => expect(mockState.profileCalls).toHaveLength(3));
    expect(mockState.profileCalls[2]?.variables).toEqual({
      profileId: 'profile-1',
      expectedVersion: 2,
      updates: { bio: 'Bio A' },
    });
    expect(screen.getByTestId('profile-rail-mutation-status')).toHaveAttribute(
      'data-state',
      'saving'
    );
  });

  it('restores only A when concurrent removals complete B-success then A-failure', async () => {
    const user = userEvent.setup();
    renderEditingSidebar();

    await user.click(screen.getByRole('button', { name: 'Remove link-a' }));
    await user.click(screen.getByRole('button', { name: 'Remove link-b' }));
    await resolveRemoveCall(1);
    await rejectRemoveCall(0);

    expect(linkTitles()).toEqual(['Alpha', 'Gamma']);

    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(mockState.removeCalls[2]?.variables).toEqual({
      profileId: 'profile-1',
      linkId: 'link-a',
      expectedVersion: 1,
    });
    expect(linkTitles()).toEqual(['Gamma']);
  });

  it('retries a conflicted removal with the authoritative link version', async () => {
    const user = userEvent.setup();
    renderEditingSidebar();

    await user.click(screen.getByRole('button', { name: 'Remove link-a' }));
    await act(async () => {
      mockState.removeCalls[0]?.reject(
        new FetchError('Conflict', 409, undefined, {
          code: 'VERSION_CONFLICT',
          currentVersion: 2,
          expectedVersion: 1,
        })
      );
      await Promise.resolve();
    });
    expect(linkTitles()).toEqual(['Alpha', 'Beta', 'Gamma']);

    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(mockState.removeCalls[1]?.variables).toEqual({
      profileId: 'profile-1',
      linkId: 'link-a',
      expectedVersion: 2,
    });
    await resolveRemoveCall(1, 3);
    expect(linkTitles()).toEqual(['Beta', 'Gamma']);
    expect(screen.getByTestId('profile-rail-mutation-status')).toHaveAttribute(
      'data-state',
      'saved'
    );
  });

  it('waits for a same-platform remove and re-adds with the returned version', async () => {
    const user = userEvent.setup();
    const requests: Array<{
      body: Record<string, unknown>;
      resolve: (response: Response) => void;
    }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string | URL | Request, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return new Promise<Response>(resolve => {
          requests.push({ body, resolve });
        });
      })
    );
    renderEditingSidebar();

    await user.click(screen.getByRole('button', { name: 'Remove link-a' }));
    await user.click(screen.getByRole('button', { name: 'Add Social link' }));
    await user.click(screen.getByRole('button', { name: 'Add Alpha' }));

    expect(requests).toHaveLength(0);
    expect(mockState.removeCalls[0]?.variables).toEqual({
      profileId: 'profile-1',
      linkId: 'link-a',
      expectedVersion: 1,
    });

    await resolveRemoveCall(0, 2);
    await waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0]?.body).toMatchObject({
      profileId: 'profile-1',
      platform: 'alpha',
      expectedVersion: 2,
    });

    await act(async () => {
      requests[0]?.resolve(
        Response.json({ linkId: 'link-a', version: 3, outcome: 'updated' })
      );
      await Promise.resolve();
    });
    await waitFor(() =>
      expect(
        screen.getByTestId('profile-rail-mutation-status')
      ).toHaveAttribute('data-state', 'saved')
    );
    expect(linkTitles()).toEqual(['Beta', 'Gamma', 'Alpha']);
  });

  it('refreshes a conflicted link token before the queued same-platform re-add', async () => {
    const user = userEvent.setup();
    const requests: Array<{
      body: Record<string, unknown>;
      resolve: (response: Response) => void;
    }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string | URL | Request, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return new Promise<Response>(resolve => {
          requests.push({ body, resolve });
        });
      })
    );
    renderEditingSidebar();

    await user.click(screen.getByRole('button', { name: 'Remove link-a' }));
    await user.click(screen.getByRole('button', { name: 'Add Social link' }));
    await user.click(screen.getByRole('button', { name: 'Add Alpha' }));

    await act(async () => {
      mockState.removeCalls[0]?.reject(
        new FetchError('Conflict', 409, undefined, {
          code: 'VERSION_CONFLICT',
          currentVersion: 2,
          expectedVersion: 1,
        })
      );
      await Promise.resolve();
    });
    await waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0]?.body).toMatchObject({
      profileId: 'profile-1',
      platform: 'alpha',
      expectedVersion: 2,
    });

    await act(async () => {
      requests[0]?.resolve(
        Response.json({ linkId: 'link-a', version: 3, outcome: 'updated' })
      );
      await Promise.resolve();
    });
    await waitFor(() =>
      expect(
        screen.getByTestId('profile-rail-mutation-status')
      ).toHaveAttribute('data-state', 'saved')
    );
    expect(linkTitles()).toEqual(['Beta', 'Gamma', 'Alpha']);
    expect(mockState.toastError).not.toHaveBeenCalled();
  });

  it('keeps a website out of the artist preview until a checked public URL comes back', async () => {
    const user = userEvent.setup();
    const pending = Promise.withResolvers<Response>();
    const confirm = vi.fn().mockReturnValue(pending.promise);
    vi.stubGlobal('fetch', confirm);
    renderEditingSidebar();
    await user.click(screen.getByRole('button', { name: 'Add Social link' }));
    await user.click(screen.getByRole('button', { name: 'Check tickets' }));
    expect(screen.queryByText('Billets')).toBeNull();
    expect(confirm).toHaveBeenCalledWith(
      '/api/chat/confirm-link',
      expect.objectContaining({
        body: expect.stringContaining('"displayText":"Billets"'),
      })
    );
    pending.resolve(
      Response.json({
        linkId: 'link-site',
        version: 1,
        publicUrl: 'https://page.example/out/w_qrstuvwxyz012345',
      })
    );
    expect(await screen.findByText('Billets')).toBeVisible();
  });

  it('preserves a completed add when an earlier remove rolls back', async () => {
    const user = userEvent.setup();
    let resolveFetch: ((response: Response) => void) | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise<Response>(resolve => {
            resolveFetch = resolve;
          })
      )
    );
    renderEditingSidebar();

    await user.click(screen.getByRole('button', { name: 'Remove link-a' }));
    await user.click(screen.getByRole('button', { name: 'Add Social link' }));
    await user.click(screen.getByRole('button', { name: 'Add Delta' }));
    expect(linkTitles()).toEqual(['Beta', 'Gamma', 'Delta']);

    await act(async () => {
      resolveFetch?.({
        ok: true,
        json: async () => ({ linkId: 'link-d', version: 1 }),
      } as Response);
      await Promise.resolve();
    });
    await rejectRemoveCall(0);

    expect(linkTitles()).toEqual(['Alpha', 'Beta', 'Gamma', 'Delta']);
  });

  it('settles quietly when a removed pending add later fails confirmation', async () => {
    const user = userEvent.setup();
    let rejectFetch: ((error: Error) => void) | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise<Response>((_resolve, reject) => {
            rejectFetch = reject;
          })
      )
    );
    renderEditingSidebar();

    await user.click(screen.getByRole('button', { name: 'Add Social link' }));
    await user.click(screen.getByRole('button', { name: 'Add Delta' }));
    await user.click(screen.getByRole('button', { name: /^Remove temp-/ }));
    expect(linkTitles()).toEqual(['Alpha', 'Beta', 'Gamma']);
    mockState.toastSuccess.mockClear();
    mockState.toastError.mockClear();

    await act(async () => {
      rejectFetch?.(new Error('confirm failed'));
      await Promise.resolve();
    });

    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    expect(screen.getByTestId('profile-rail-mutation-status')).toHaveAttribute(
      'data-state',
      'saved'
    );
    expect(mockState.toastSuccess).not.toHaveBeenCalled();
    expect(mockState.toastError).not.toHaveBeenCalled();
  });

  it('cancels late UI effects after unmount and remounts from source truth once', async () => {
    const user = userEvent.setup();
    const view = renderEditingSidebar();
    openAboutTab();
    await user.click(screen.getByRole('button', { name: 'Set bio A' }));
    expect(mockState.profileCalls).toHaveLength(1);

    view.unmount();
    await rejectProfileCall(0);
    expect(mockState.toastError).not.toHaveBeenCalled();

    renderEditingSidebar();
    openAboutTab();
    expect(screen.getByTestId('bio-value')).toHaveTextContent('Original bio');
    expect(mockState.profileCalls).toHaveLength(1);
  });

  it('keeps the same card and fixed-height status node through error and retry', async () => {
    const user = userEvent.setup();
    renderEditingSidebar();
    openAboutTab();
    const card = screen.getByTestId('profile-contact-tabbed-card');
    const status = screen.getByTestId('profile-rail-mutation-status');
    const aboutContent = screen.getByTestId('bio-value').parentElement;

    await user.click(screen.getByRole('button', { name: 'Set bio A' }));
    await rejectProfileCall(0);
    expect(status).toHaveAttribute('data-state', 'error');
    await user.click(screen.getByRole('button', { name: 'Retry' }));

    expect(screen.getByTestId('profile-contact-tabbed-card')).toBe(card);
    expect(screen.getByTestId('profile-rail-mutation-status')).toBe(status);
    expect(screen.getByTestId('bio-value').parentElement).toBe(aboutContent);
    expect(status).toHaveClass('h-7', 'shrink-0', 'overflow-hidden');
  });
});
