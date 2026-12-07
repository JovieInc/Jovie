import {
  dehydrate,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';
import { render as renderWithClient, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import { queryKeys } from '@/lib/queries/keys';
import { getDehydratedState } from '@/lib/queries/server';
import { renderWithQueryClient as render } from '@/tests/utils/test-utils';

const {
  loadRouteContextMock,
  contactsPageClientMock,
  audienceServerDataMock,
  tourDatesMock,
  lazyAudienceMock,
  dashboardUserIdMock,
  captureErrorMock,
  prefetchQueryMock,
} = vi.hoisted(() => ({
  loadRouteContextMock: vi.fn(),
  contactsPageClientMock: vi.fn(),
  audienceServerDataMock: vi.fn(),
  tourDatesMock: vi.fn(),
  lazyAudienceMock: vi.fn(),
  dashboardUserIdMock: vi.fn(),
  captureErrorMock: vi.fn(),
  prefetchQueryMock: vi.fn(),
}));

// Keep ≤8 vi.mock calls (test-hygiene MOCK_BUDGET). Prefetch queryFn is never
// invoked because getQueryClient.prefetchQuery is mocked.
vi.mock('@/lib/error-tracking', () => ({ captureError: captureErrorMock }));

vi.mock('@/lib/queries/server', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/queries/server')>()),
  getDehydratedState: vi.fn(),
  getQueryClient: () => ({
    prefetchQuery: prefetchQueryMock,
  }),
}));

vi.mock('@/app/app/(shell)/app-shell-route-context', () => ({
  loadAppShellRouteContext: loadRouteContextMock,
  requireAppShellDashboardUserId: dashboardUserIdMock,
}));

vi.mock('@/app/app/(shell)/dashboard/audience/audience-data', () => ({
  getAudienceServerData: audienceServerDataMock,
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

import ContactsPage, {
  resolveContactsWorkspaceTab,
} from '@/app/app/(shell)/contacts/page';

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
    tourDatesMock.mockReset();
    lazyAudienceMock.mockReset();
    prefetchQueryMock.mockReset().mockResolvedValue(undefined);
    vi.mocked(getDehydratedState).mockReset();
    dashboardUserIdMock.mockReset().mockReturnValue('user_1');
    captureErrorMock.mockReset().mockResolvedValue(undefined);
    tourDatesMock.mockResolvedValue([]);
    loadRouteContextMock.mockResolvedValue({
      ok: true,
      profileId: profile.id,
      dashboardData: { selectedProfile: profile, user: { id: 'user_1' } },
    });
  });

  it('prefetches contacts and renders the hydrated workspace', async () => {
    const key = queryKeys.contacts.list(profile.id);
    const server = new QueryClient();
    server.setQueryData(key, [{ id: 'prefetched-contact' }]);
    vi.mocked(getDehydratedState).mockReturnValue(dehydrate(server));
    const browser = new QueryClient();
    const workspace = await ContactsPage();
    renderWithClient(
      <QueryClientProvider client={browser}>{workspace}</QueryClientProvider>
    );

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
    expect(browser.getQueryData(key)).toEqual([{ id: 'prefetched-contact' }]);
    expect(screen.getByText('Contacts workspace')).toBeInTheDocument();
  });

  it('normalizes the contacts and audience workspace tabs', async () => {
    expect(resolveContactsWorkspaceTab('audience')).toBe('audience');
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
  async function resolveAudienceWorkspace() {
    const tree = await ContactsPage({
      searchParams: Promise.resolve({ tab: 'audience' }),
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

    const client = new QueryClient();
    const key = queryKeys.audience.members(profile.id, {
      sort: 'lastSeen',
      direction: 'desc',
      segments: [],
      view: 'all',
    });
    client.setQueryData(
      key,
      {
        pages: [{ rows: [{ id: 'old-row' }], total: 1 }],
        pageParams: ['first'],
      },
      { updatedAt: 1 }
    );
    const workspace = await resolveAudienceWorkspace();
    renderWithClient(
      <QueryClientProvider client={client}>{workspace}</QueryClientProvider>
    );

    expect(screen.getByText('Audience client')).toBeInTheDocument();
    expect(client.getQueryData(key)).toEqual({
      pages: [{ rows: [], total: 0 }],
      pageParams: ['first'],
    });
    expect(audienceServerDataMock).toHaveBeenCalledOnce();
    expect(audienceServerDataMock).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user_1',
        selectedProfileId: profile.id,
      })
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
      expect(captureErrorMock).toHaveBeenCalledWith(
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
        expect(captureErrorMock).toHaveBeenCalledWith(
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
