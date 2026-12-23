import { render, screen } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';

const {
  loadRouteContextMock,
  contactsPageClientMock,
  audienceServerDataMock,
  audienceOverviewDataMock,
  tourDatesMock,
  lazyAudienceMock,
  audienceInsightsMock,
  dashboardUserIdMock,
  prefetchQueryMock,
} = vi.hoisted(() => ({
  loadRouteContextMock: vi.fn(),
  contactsPageClientMock: vi.fn(),
  audienceServerDataMock: vi.fn(),
  audienceOverviewDataMock: vi.fn(),
  tourDatesMock: vi.fn(),
  lazyAudienceMock: vi.fn(),
  audienceInsightsMock: vi.fn(),
  dashboardUserIdMock: vi.fn(),
  prefetchQueryMock: vi.fn(),
}));

// Keep ≤8 vi.mock calls (test-hygiene MOCK_BUDGET). Prefetch queryFn is never
// invoked because getQueryClient.prefetchQuery is mocked.

vi.mock('@/lib/queries/server', () => ({
  getDehydratedState: vi.fn(),
  getQueryClient: () => ({
    prefetchQuery: prefetchQueryMock,
  }),
}));

vi.mock('@/lib/queries/HydrateClient', () => ({
  HydrateClient: ({
    children,
  }: {
    readonly children: ReactNode;
    readonly state?: unknown;
  }) => <div data-testid='hydrate-client'>{children}</div>,
}));

vi.mock('@/app/app/(shell)/app-shell-route-context', () => ({
  loadAppShellRouteContext: loadRouteContextMock,
  requireAppShellDashboardUserId: dashboardUserIdMock,
}));

vi.mock('@/app/app/(shell)/dashboard/audience/audience-data', () => ({
  getAudienceServerData: audienceServerDataMock,
}));

vi.mock('@/app/app/(shell)/dashboard/audience/audience-overview-data', () => ({
  getAudienceOverviewData: audienceOverviewDataMock,
}));

vi.mock('@/components/features/dashboard/audience/AudienceOverview', () => ({
  AudienceOverview: (props: { readonly peopleCount: number }) => (
    <div>Audience overview: {props.peopleCount}</div>
  ),
}));

vi.mock('@/app/app/(shell)/dashboard/tour-dates/actions', () => ({
  loadUpcomingTourDates: tourDatesMock,
}));

vi.mock(
  '@/components/features/dashboard/organisms/LazyDashboardAudienceClient',
  () => ({
    LazyDashboardAudienceClient: (props: unknown) => {
      lazyAudienceMock(props);
      return <div>Audience client</div>;
    },
  })
);

vi.mock('@/app/app/(shell)/contacts/ContactsPageClient', () => ({
  ContactsPageClient: (props: unknown) => {
    contactsPageClientMock(props);
    return <div>Contacts workspace</div>;
  },
}));

vi.mock(
  '@/components/features/dashboard/audience/AudienceInsightsView',
  () => ({
    AudienceInsightsView: () => {
      audienceInsightsMock();
      return <div>Insights workspace</div>;
    },
  })
);

import ContactsPage, {
  resolveContactsWorkspaceTab,
} from '@/app/app/(shell)/contacts/page';
import * as errorTracking from '@/lib/error-tracking';

const profile = {
  id: 'profile_123',
  displayName: 'Tim White',
  username: 'tim',
  usernameNormalized: 'tim-white',
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
};

describe('canonical contacts page', () => {
  beforeEach(() => {
    loadRouteContextMock.mockReset();
    contactsPageClientMock.mockReset();
    audienceServerDataMock.mockReset();
    audienceOverviewDataMock.mockReset();
    tourDatesMock.mockReset();
    lazyAudienceMock.mockReset();
    audienceInsightsMock.mockReset();
    prefetchQueryMock.mockReset().mockResolvedValue(undefined);
    dashboardUserIdMock.mockReset().mockReturnValue('user_1');
    vi.spyOn(errorTracking, 'captureError').mockResolvedValue(undefined);
    tourDatesMock.mockResolvedValue([]);
    loadRouteContextMock.mockResolvedValue({
      ok: true,
      profileId: profile.id,
      dashboardData: { selectedProfile: profile, user: { id: 'user_1' } },
    });
  });

  it('prefetches contacts and renders the hydrated workspace', async () => {
    render(await ContactsPage());

    expect(loadRouteContextMock).toHaveBeenCalledWith({
      route: APP_ROUTES.CONTACTS,
      dashboardErrorLogMessage: 'Dashboard data load failed on contacts page',
      dashboardErrorMessage:
        'Failed to load contacts. Please refresh the page.',
    });
    expect(prefetchQueryMock).toHaveBeenCalledWith({
      queryKey: ['contacts', 'list', profile.id],
      queryFn: expect.any(Function),
    });
    expect(contactsPageClientMock).toHaveBeenCalledWith({
      profileId: profile.id,
      artistName: profile.displayName,
      artistHandle: profile.usernameNormalized,
    });
    expect(screen.getByTestId('hydrate-client')).toBeInTheDocument();
    expect(screen.getByText('Contacts workspace')).toBeInTheDocument();
  });

  it('skips contacts prefetch on the insights tab', async () => {
    render(
      await ContactsPage({
        searchParams: Promise.resolve({ tab: 'insights' }),
      })
    );

    expect(audienceInsightsMock).toHaveBeenCalledOnce();
    expect(prefetchQueryMock).not.toHaveBeenCalled();
    expect(contactsPageClientMock).not.toHaveBeenCalled();
  });

  it('normalizes the contacts and audience workspace tabs', async () => {
    expect(resolveContactsWorkspaceTab('audience')).toBe('audience');
    expect(resolveContactsWorkspaceTab('insights')).toBe('insights');
    expect(resolveContactsWorkspaceTab('other')).toBe('contacts');

    render(
      await ContactsPage({
        searchParams: Promise.resolve({ q: 'berlin', page: '2' }),
      })
    );

    expect(screen.getByText('Contacts workspace')).toBeInTheDocument();
  });

  it('renders the shared route-context error', async () => {
    loadRouteContextMock.mockResolvedValue({
      ok: false,
      error: <div>Route error</div>,
    });

    render(await ContactsPage());

    expect(screen.getByText('Route error')).toBeInTheDocument();
    expect(contactsPageClientMock).not.toHaveBeenCalled();
  });

  // Async server components nested under Suspense don't resolve under RTL;
  // resolve the inner workspace the way release-tasks-page.test.tsx does.
  async function resolveAudienceWorkspace(
    searchParams: Record<string, string> = { tab: 'audience', list: 'all' }
  ) {
    const tree = await ContactsPage({
      searchParams: Promise.resolve(searchParams),
    });
    type ChildElement<Child> = ReactElement<{ children: Child }>;
    type ServerElement = ReactElement<
      unknown,
      (props: unknown) => Promise<ReactElement>
    >;
    const contentRegion = (
      tree as ChildElement<ChildElement<ChildElement<ServerElement>>>
    ).props.children;
    const suspense = contentRegion.props.children;
    const inner = suspense.props.children;
    return inner.type(inner.props) as Promise<ReactElement>;
  }

  it('renders the audience workspace from the bounded server read', async () => {
    audienceServerDataMock.mockResolvedValue({
      mode: 'members',
      view: 'all',
      rows: [],
      total: 0,
      page: 1,
      pageSize: 25,
      sort: 'lastSeen',
      direction: 'desc',
      subscriberCount: 0,
      totalAudienceCount: 0,
    });

    render(await resolveAudienceWorkspace());

    expect(screen.getByText('Audience client')).toBeInTheDocument();
    expect(audienceServerDataMock).toHaveBeenCalledOnce();
    expect(audienceServerDataMock).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user_1',
        selectedProfileId: profile.id,
      })
    );
  });

  it('opens the Audience tab on the people-and-growth overview', async () => {
    audienceOverviewDataMock.mockResolvedValue({
      peopleCount: 1204,
      recentPeopleCount: 86,
      anonymousCount: 312,
      growth: [1118, 1204],
      people: [],
    });

    render(await resolveAudienceWorkspace({ tab: 'audience' }));

    expect(screen.getByText('Audience overview: 1204')).toBeInTheDocument();
    expect(audienceOverviewDataMock).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user_1', profileId: profile.id })
    );
    expect(audienceServerDataMock).not.toHaveBeenCalled();
    expect(lazyAudienceMock).not.toHaveBeenCalled();
  });

  it('shows the audience error when the overview read fails', async () => {
    audienceOverviewDataMock.mockRejectedValue(new Error('db down'));

    render(await resolveAudienceWorkspace({ tab: 'audience' }));

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Failed to load audience data. Please refresh the page.'
    );
    expect(errorTracking.captureError).toHaveBeenCalledWith(
      'Contacts audience overview failed',
      expect.any(Error),
      { route: APP_ROUTES.CONTACTS }
    );
  });

  it('shows the contacts error when route context never resolves', async () => {
    vi.useFakeTimers();
    try {
      loadRouteContextMock.mockReturnValue(new Promise(() => {}));
      const pending = ContactsPage();
      await vi.advanceTimersByTimeAsync(10_001);
      render(await pending);

      expect(screen.getByRole('alert')).toHaveTextContent(
        'Failed to load contacts. Please refresh the page.'
      );
      expect(contactsPageClientMock).not.toHaveBeenCalled();
      expect(errorTracking.captureError).toHaveBeenCalledWith(
        'Contacts route context load failed',
        expect.objectContaining({
          message: 'Contacts route context timed out after 10000ms',
        }),
        { route: APP_ROUTES.CONTACTS }
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(['audience', 'tour dates'])(
    'shows the audience error when %s never resolves',
    async read => {
      vi.useFakeTimers();
      try {
        audienceServerDataMock.mockResolvedValue({ rows: [] });
        (read === 'audience'
          ? audienceServerDataMock
          : tourDatesMock
        ).mockReturnValue(new Promise(() => {}));
        const pending = resolveAudienceWorkspace();
        await vi.advanceTimersByTimeAsync(10_001);
        render(await pending);

        expect(screen.getByRole('alert')).toHaveTextContent(
          'Failed to load audience data. Please refresh the page.'
        );
        expect(lazyAudienceMock).not.toHaveBeenCalled();
        expect(audienceServerDataMock).toHaveBeenCalledOnce();
        expect(tourDatesMock).toHaveBeenCalledOnce();
        expect(errorTracking.captureError).toHaveBeenCalledWith(
          'Contacts audience workspace failed',
          expect.objectContaining({
            message: 'Contacts audience data timed out after 10000ms',
          }),
          { route: APP_ROUTES.CONTACTS }
        );
      } finally {
        vi.useRealTimers();
      }
    }
  );

  it('fails visibly when no artist profile is available', async () => {
    loadRouteContextMock.mockResolvedValue({
      ok: true,
      profileId: null,
      dashboardData: { selectedProfile: null },
    });

    render(await ContactsPage());

    expect(
      screen.getByText(
        'Unable to load your artist profile. Please refresh the page.'
      )
    ).toBeInTheDocument();
    expect(contactsPageClientMock).not.toHaveBeenCalled();
  });
});
