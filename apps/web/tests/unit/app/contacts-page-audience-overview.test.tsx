import { render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';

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

import ContactsPage from '@/app/app/(shell)/contacts/page';
import * as errorTracking from '@/lib/error-tracking';

const profile = { id: 'profile_123', username: 'tim' };

// Async server components nested under Suspense don't resolve under RTL;
// resolve the inner overview the way contacts-page.test.tsx does.
async function resolveOverview() {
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

  it('opens the Audience tab on people and growth', async () => {
    overviewDataMock.mockResolvedValue({
      peopleCount: 1204,
      recentPeopleCount: 86,
      anonymousCount: 312,
      growth: [1118, 1204],
      people: [],
    });

    render(await resolveOverview());

    expect(screen.getByTestId('audience-overview')).toBeInTheDocument();
    expect(screen.getByText('1,204')).toBeInTheDocument();
    expect(
      screen.getByRole('link', {
        name: "And 312 visitors who haven't left a name",
      })
    ).toHaveAttribute('href', APP_ROUTES.CONTACTS_AUDIENCE_LIST);
    expect(overviewDataMock).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'user_1', profileId: profile.id })
    );
  });

  it('shows the audience error when the overview read fails', async () => {
    overviewDataMock.mockRejectedValue(new Error('db down'));

    render(await resolveOverview());

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Failed to load audience data. Please refresh the page.'
    );
    expect(errorTracking.captureError).toHaveBeenCalledWith(
      'Contacts audience overview failed',
      expect.any(Error),
      { route: APP_ROUTES.CONTACTS }
    );
  });
});
