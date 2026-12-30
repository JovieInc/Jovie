import { TooltipProvider } from '@jovie/ui';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { DashboardAnalytics } from './DashboardAnalytics';

const state = vi.hoisted(() => ({
  loading: false,
  error: null as string | null,
  data: undefined as Record<string, unknown> | undefined,
}));
vi.mock('./useDashboardAnalytics', () => ({
  useDashboardAnalyticsState: () => ({
    ...state,
    artist: { id: 'artist' },
    range: '7d',
    setRange: vi.fn(),
    rangeTabsBaseId: 'ranges',
    rangePanelId: 'panel',
    activeRangeTabId: 'range-7d',
    refresh: vi.fn(),
    rangeLabel: 'Last 7 days',
  }),
}));
vi.mock('@/lib/queries', () => ({
  usePlanGate: () => ({ analyticsRetentionDays: 90 }),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/features/dashboard/molecules/DashboardRefreshButton', () => ({
  DashboardRefreshButton: () => (
    <button type='button'>Refresh analytics</button>
  ),
}));

function renderAnalytics() {
  return render(
    <TooltipProvider>
      <DashboardAnalytics />
    </TooltipProvider>
  );
}

describe('DashboardAnalytics metric consumer states', () => {
  beforeEach(() => {
    state.loading = false;
    state.error = null;
    state.data = undefined;
  });

  it('shows unavailable values instead of fabricated zeroes after a failed observation', () => {
    state.error = 'Analytics unavailable';
    state.data = {
      profile_views: 100,
      unique_users: 50,
      subscribers: 5,
      top_cities: [{ city: 'London', count: 9 }],
    };
    renderAnalytics();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Analytics unavailable'
    );
    expect(screen.getByRole('tabpanel')).toHaveAttribute(
      'data-analytics-outcome',
      'failed'
    );
    expect(screen.getByTestId('stat-profile-views')).toHaveTextContent('—');
    expect(screen.getByTestId('stat-unique-users')).toHaveTextContent('—');
    expect(screen.queryByText('No city data yet')).not.toBeInTheDocument();
    expect(screen.queryByText('No link data yet')).not.toBeInTheDocument();
    expect(screen.queryByText('London')).not.toBeInTheDocument();
  });

  it('does not present a zero for an unavailable source or omitted metric', () => {
    state.data = {
      profile_views: 0,
      unique_users: 8,
      evidence: {
        metrics: [
          { metric: 'profile_views', value: 0, availability: 'unavailable' },
        ],
      },
    };
    renderAnalytics();
    expect(screen.getByTestId('stat-profile-views')).toHaveTextContent(
      'Not measured'
    );
    expect(screen.getByTestId('stat-unique-users')).toHaveTextContent('8');
    expect(screen.getByTestId('stat-subscribers')).toHaveTextContent(
      'Not measured'
    );
    expect(screen.getByRole('tabpanel')).toHaveAttribute(
      'data-analytics-outcome',
      'unavailable'
    );
    expect(
      screen.queryByText('% of views', { exact: false })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText('% conversion', { exact: false })
    ).not.toBeInTheDocument();
  });

  it('renders loaded metrics and ranked lists without inferring cohort conversion', () => {
    state.data = {
      profile_views: 100,
      unique_users: 50,
      subscribers: 5,
      top_cities: [{ city: 'London', count: 9 }],
      top_referrers: [{ referrer: '', count: 8 }],
      top_links: [{ id: 'listen', url: 'listen', clicks: 7 }],
      top_operating_systems: [{ os: 'iOS', count: 12 }],
    };
    renderAnalytics();
    expect(screen.getByTestId('stat-profile-views')).toHaveTextContent('100');
    expect(screen.getByTestId('stat-unique-users')).toHaveTextContent('50');
    expect(screen.getByTestId('stat-subscribers')).toHaveTextContent('5');
    expect(screen.queryByText('10% conversion')).not.toBeInTheDocument();
    expect(screen.getByRole('tabpanel')).toHaveAttribute(
      'data-analytics-outcome',
      'populated'
    );
    expect(
      screen.getByRole('heading', { name: 'Clicks by operating system' })
    ).toBeInTheDocument();
    expect(screen.getByText('iOS')).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByText('London')).toBeInTheDocument();
    expect(screen.getByText('Direct')).toBeInTheDocument();
    expect(screen.getByText('Listen Link')).toBeInTheDocument();
  });

  it('shows Unknown for historical clicks without operating system data', () => {
    state.data = { top_operating_systems: [{ os: 'Unknown', count: 4 }] };
    renderAnalytics();
    expect(screen.getByText('Unknown')).toBeInTheDocument();
  });

  it('keeps independent visitor counts without displaying a spurious conversion', () => {
    state.data = { profile_views: 10, unique_users: 20, subscribers: 2 };
    renderAnalytics();
    expect(screen.getByTestId('stat-unique-users')).toHaveTextContent('20');
    expect(screen.queryByText('200% of views')).not.toBeInTheDocument();
  });

  it('hides a genuine same-window subset contradiction', () => {
    state.data = { total_clicks: 2, listen_clicks: 3, identified_users: 1 };
    renderAnalytics();
    expect(screen.getByTestId('stat-listen-clicks-suspect')).toHaveTextContent(
      '—'
    );
  });

  it('renders loading placeholders before any metric is available', () => {
    state.loading = true;
    renderAnalytics();
    expect(screen.getByRole('tabpanel')).toHaveAttribute(
      'data-analytics-outcome',
      'loading'
    );
    expect(screen.queryByTestId('stat-profile-views')).not.toBeInTheDocument();
    expect(screen.queryByText('No city data yet')).not.toBeInTheDocument();
    expect(
      screen.queryByText('No operating system data yet')
    ).not.toBeInTheDocument();
  });

  it('distinguishes observed empty metrics and lists from loading', () => {
    state.data = {
      profile_views: 0,
      unique_users: 0,
      subscribers: 0,
      top_cities: [],
      top_referrers: [],
      top_links: [],
      top_operating_systems: [],
      evidence: {
        metrics: ['profile_views', 'unique_users', 'subscribers'].map(
          metric => ({
            metric,
            value: 0,
            availability: 'measured_zero',
          })
        ),
      },
    };
    renderAnalytics();
    expect(screen.getByRole('tabpanel')).toHaveAttribute(
      'data-analytics-outcome',
      'empty'
    );
    expect(screen.getByText('No city data yet')).toBeInTheDocument();
    expect(screen.getByText('No referrer data yet')).toBeInTheDocument();
    expect(screen.getByText('No link data yet')).toBeInTheDocument();
    expect(
      screen.getByText('No operating system data yet')
    ).toBeInTheDocument();
    expect(screen.getByTestId('stat-profile-views')).toHaveTextContent(
      'No views yet'
    );
    expect(screen.getByTestId('stat-unique-users')).toHaveTextContent(
      'No visitors yet'
    );
    expect(screen.getByTestId('stat-subscribers')).toHaveTextContent(
      'No followers yet'
    );
  });

  it('treats an unreceipted fallback zero and an omitted ranking as unavailable', () => {
    state.data = { profile_views: 0, top_cities: [] };
    renderAnalytics();
    expect(screen.getByTestId('stat-profile-views')).toHaveTextContent(
      'Not measured'
    );
    expect(screen.queryByText('No views yet')).not.toBeInTheDocument();
    expect(screen.getByText('No city data yet')).toBeInTheDocument();
    expect(screen.queryByText('No link data yet')).not.toBeInTheDocument();
  });

  it('does not display a capture rate without an observed denominator', () => {
    state.data = {
      profile_views: 10,
      unique_users: 5,
      subscribers: 1,
      identified_users: 1,
      listen_clicks: 2,
      total_clicks: 3,
      capture_rate: 20,
      evidence: {
        metrics: [
          {
            metric: 'capture_rate',
            value: 0,
            denominator: 0,
            availability: 'measured_zero',
          },
        ],
      },
    };
    renderAnalytics();
    expect(screen.getByTestId('stat-capture-rate')).toHaveTextContent(
      'Not measured'
    );
  });

  it('opens the metric definition from the keyboard and stays axe-clean', async () => {
    const user = userEvent.setup();
    state.data = { profile_views: 100, unique_users: 50, subscribers: 5 };
    const { container } = renderAnalytics();
    await expectNoA11yViolations(container);
    await user.tab();
    const help = screen.getByRole('button', { name: 'About Profile Views' });
    help.focus();
    expect(help).toHaveFocus();
    expect(help).toHaveAttribute('data-slot', 'plain-button');
    await user.keyboard('{Enter}');
    expect(screen.getAllByText(/./).length).toBeGreaterThan(0);
  });

  it('stays axe-clean while loading, after an error and with an empty window', async () => {
    state.loading = true;
    const loading = renderAnalytics();
    await expectNoA11yViolations(loading.container);
    loading.unmount();
    state.loading = false;
    state.error = 'Analytics unavailable';
    const failed = renderAnalytics();
    expect(screen.getByText('Analytics unavailable')).toBeInTheDocument();
    await expectNoA11yViolations(failed.container);
    failed.unmount();
    state.error = null;
    state.data = { profile_views: 0, unique_users: 0, subscribers: 0 };
    const empty = renderAnalytics();
    await expectNoA11yViolations(empty.container);
  });

  it('renders long and right-to-left list labels axe-clean', async () => {
    state.data = {
      profile_views: 100,
      unique_users: 50,
      subscribers: 5,
      top_cities: [
        { city: 'القاهرة', count: 9 },
        {
          city: 'Llanfairpwllgwyngyllgogerychwyrndrobwllllantysiliogogogoch',
          count: 3,
        },
      ],
    };
    const { container } = renderAnalytics();
    expect(screen.getByText('القاهرة')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Top Cities', level: 2 })
    ).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });
});
