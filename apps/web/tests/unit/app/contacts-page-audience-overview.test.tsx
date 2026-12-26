import { render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import { SCREEN_CERT_APP_SHELL_PROFILE_ID } from '@/lib/screen-cert/app-shell-fixture-gate';

const { loadRouteContextMock, dashboardUserIdMock, overviewDataMock } =
  vi.hoisted(() => ({
    loadRouteContextMock: vi.fn(),
    dashboardUserIdMock: vi.fn(),
    overviewDataMock: vi.fn(),
  }));

vi.mock('@/app/app/(shell)/app-shell-route-context', () => ({
  loadAppShellRouteContext: loadRouteContextMock,
  requireAppShellDashboardUserId: dashboardUserIdMock,
}));

vi.mock('@/app/app/(shell)/dashboard/audience/audience-overview-data', () => ({
  getAudienceOverviewData: overviewDataMock,
}));

vi.mock('@/app/app/(shell)/dashboard/audience/audience-data', () => ({
  getAudienceServerData: vi.fn(async ({ view }) => ({
    view,
    rows: [],
    hasMore: true,
    nextCursor: 'next',
  })),
}));
vi.mock('@/app/app/(shell)/dashboard/tour-dates/actions', () => ({
  loadUpcomingTourDates: vi.fn(async () => []),
}));
vi.mock(
  '@/components/features/dashboard/organisms/LazyDashboardAudienceClient',
  () => ({
    LazyDashboardAudienceClient: ({
      view,
      overview,
      nextCursor,
    }: {
      view: string;
      overview: { peopleCount: number };
      nextCursor: string;
    }) => (
      <div>
        {view} {overview.peopleCount} {nextCursor}
      </div>
    ),
  })
);

import ContactsPage from '@/app/app/(shell)/contacts/page';
import * as errorTracking from '@/lib/error-tracking';

const profile = {
  id: 'profile_123',
  username: 'artist',
  usernameNormalized: 'artist',
  displayName: 'An Artist',
  createdAt: new Date('2026-01-01'),
};

// Async server components nested under Suspense don't resolve under RTL;
// resolve the inner overview the way contacts-page.test.tsx does.
async function resolveOverview(params: Record<string, string> = {}) {
  const tree = await ContactsPage({
    searchParams: Promise.resolve({ tab: 'audience', ...params }),
  });
  type ChildElement<Child> = ReactElement<{ children: Child }>;
  type ServerElement = ReactElement<
    unknown,
    (props: unknown) => Promise<ReactElement>
  >;
  const contentRegion = (
    tree as ChildElement<ChildElement<ChildElement<ServerElement>>>
  ).props.children;
  const inner = contentRegion.props.children.props.children;
  return inner.type(inner.props) as Promise<ReactElement>;
}

describe('contacts page Audience overview', () => {
  beforeEach(() => {
    overviewDataMock.mockReset();
    dashboardUserIdMock.mockReset().mockReturnValue('user_1');
    vi.spyOn(errorTracking, 'captureError').mockResolvedValue(undefined);
    loadRouteContextMock.mockResolvedValue({
      ok: true,
      profileId: profile.id,
      dashboardData: { selectedProfile: profile, user: { id: 'user_1' } },
    });
  });

  it.each(['development', 'production'])(
    'reserves synthetic people for the managed capture in %s',
    async deployment => {
      vi.stubEnv('NEXT_PUBLIC_E2E_MODE', '1');
      vi.stubEnv('VERCEL_ENV', deployment);
      try {
        const fixture = { ...profile, id: SCREEN_CERT_APP_SHELL_PROFILE_ID };
        loadRouteContextMock.mockResolvedValue({
          ok: true,
          profileId: fixture.id,
          dashboardData: { selectedProfile: fixture, user: { id: 'user_1' } },
        });
        overviewDataMock.mockResolvedValue({ peopleCount: 17 });
        render(await resolveOverview());
        if (deployment === 'production') {
          expect(screen.getByText('identified 17 next')).toBeInTheDocument();
          expect(overviewDataMock).toHaveBeenCalledOnce();
        } else {
          expect(screen.getByText('identified 1204')).toBeInTheDocument();
          expect(overviewDataMock).not.toHaveBeenCalled();
        }
      } finally {
        vi.unstubAllEnvs();
      }
    }
  );

  it.each([
    [{}, 'identified'],
    [{ list: 'all' }, 'all'],
    [{ view: 'anonymous' }, 'anonymous'],
    [{ view: 'contacts' }, 'contacts'],
    [{ sort: 'visits' }, 'all'],
    [{ view: 'identified', list: 'all' }, 'identified'],
  ] as const)(
    'keeps the chart, rows and cursor together for %o',
    async (params, view) => {
      overviewDataMock.mockResolvedValue({ peopleCount: 1204 });
      render(await resolveOverview(params));
      expect(screen.getByText(`${view} 1204 next`)).toBeInTheDocument();
      expect(overviewDataMock).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'user_1',
          profileId: profile.id,
          view,
        })
      );
    }
  );
  it('shows the audience error when the overview read fails', async () => {
    overviewDataMock.mockRejectedValue(new Error('db down'));

    render(await resolveOverview());

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Failed to load audience data. Please refresh the page.'
    );
    expect(errorTracking.captureError).toHaveBeenCalledWith(
      'Contacts audience workspace failed',
      expect.any(Error),
      { route: APP_ROUTES.CONTACTS }
    );
  });
});
