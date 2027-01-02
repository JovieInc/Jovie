import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import type { DashboardAnalyticsResponse } from '@/types/analytics';

const { useDashboardAnalyticsQueryMock } = vi.hoisted(() => ({
  useDashboardAnalyticsQueryMock: vi.fn(),
}));

vi.mock('@/lib/queries', () => ({
  useDashboardAnalyticsQuery: useDashboardAnalyticsQueryMock,
}));

import {
  ProfileRailActivity,
  ProfileRailActivityView,
} from './ProfileRailActivity';

const loaded: DashboardAnalyticsResponse = {
  profile_views: 1240,
  total_clicks: 318,
  top_cities: [],
  top_countries: [],
  top_referrers: [],
};

beforeEach(() => {
  useDashboardAnalyticsQueryMock.mockReset();
  useDashboardAnalyticsQueryMock.mockReturnValue({
    data: loaded,
    isPending: false,
    isFetching: false,
    isError: false,
  });
});

describe('ProfileRailActivityView', () => {
  it('names the window once in the header and lists both stats', async () => {
    const { container } = render(
      <ProfileRailActivityView data={loaded} loading={false} />
    );
    const section = screen.getByTestId('profile-rail-activity');
    expect(within(section).getByText('Activity')).toBeInTheDocument();
    expect(within(section).getAllByText(/last 30 days/i)).toHaveLength(1);
    expect(
      screen.getByTestId('profile-rail-activity-profile-views')
    ).toHaveTextContent('Profile Views1,240');
    expect(
      screen.getByTestId('profile-rail-activity-link-clicks')
    ).toHaveTextContent('Link Clicks318');
    await expectNoA11yViolations(container);
  });

  it('shows a click on its own when no visit was recorded', () => {
    render(
      <ProfileRailActivityView
        data={{ ...loaded, profile_views: 0, total_clicks: 1 }}
        loading={false}
      />
    );
    expect(screen.queryByText('Profile Views')).toBeNull();
    expect(
      screen.getByTestId('profile-rail-activity-link-clicks')
    ).toHaveTextContent('Link Clicks1');
  });

  it('shows a skeleton only while there is nothing cached', () => {
    render(<ProfileRailActivityView data={undefined} loading />);
    expect(
      screen.getByRole('status', { name: 'Loading Analytics' })
    ).toBeInTheDocument();
  });

  it('says one quiet line when the window has no visits', () => {
    render(
      <ProfileRailActivityView
        data={{ ...loaded, profile_views: 0, total_clicks: 0 }}
        loading={false}
      />
    );
    expect(screen.getByText('No visits yet.')).toBeInTheDocument();
  });

  it('keeps last good numbers on a failed refetch, and errors without data', () => {
    const { rerender } = render(
      <ProfileRailActivityView data={loaded} loading={false} isError />
    );
    expect(screen.getByText('1,240')).toBeInTheDocument();
    rerender(<ProfileRailActivityView data={null} loading={false} isError />);
    expect(screen.getByText('Analytics unavailable.')).toBeInTheDocument();
  });

  it('marks a background refetch busy without hiding the numbers', () => {
    render(
      <ProfileRailActivityView data={loaded} loading={false} isFetching />
    );
    expect(screen.getByText('318').closest('[aria-busy]')).toHaveAttribute(
      'aria-busy',
      'true'
    );
  });
});

describe('ProfileRailActivity', () => {
  it('reads the cached 30-day traffic query', () => {
    render(<ProfileRailActivity />);
    expect(useDashboardAnalyticsQueryMock).toHaveBeenCalledWith({
      range: '30d',
      view: 'traffic',
    });
    expect(screen.getByText('1,240')).toBeInTheDocument();
  });
});
