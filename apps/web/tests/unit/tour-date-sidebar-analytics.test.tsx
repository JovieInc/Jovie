import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// ---------------------------------------------------------------------------
// Hoisted mocks
// ---------------------------------------------------------------------------

const { mockUseTourDateAnalyticsQuery } = vi.hoisted(() => ({
  mockUseTourDateAnalyticsQuery: vi.fn(),
}));

// Mock all query hooks used by TourDateSidebar
vi.mock('@/lib/queries', () => ({
  useDeleteTourDateMutation: vi.fn(() => ({ mutate: vi.fn() })),
  useUpdateTourDateMutation: vi.fn(() => ({
    mutate: vi.fn(),
    isPending: false,
  })),
  useTourDateAnalyticsQuery: mockUseTourDateAnalyticsQuery,
}));

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

// Mock the action builder
vi.mock(
  '@/components/features/dashboard/organisms/tour-dates/tour-date-actions',
  () => ({
    buildTourDateActions: vi.fn(() => []),
  })
);

vi.mock('@/components/molecules/LoadingSkeleton', () => ({
  LoadingSkeleton: () => <div data-testid='loading-skeleton' />,
}));

vi.mock('@jovie/ui', async importOriginal => ({
  ...(await importOriginal<typeof import('@jovie/ui')>()),
  ConfirmDialog: () => null,
}));

vi.mock('@/components/atoms/Icon', () => ({
  Icon: ({ name }: { name: string }) => <span data-testid={`icon-${name}`} />,
}));

vi.mock('@/components/organisms/table', () => ({
  convertToCommonDropdownItems: vi.fn(() => []),
}));

// ---------------------------------------------------------------------------
// Import component
// ---------------------------------------------------------------------------

const { TourDateSidebar } = await import(
  '@/components/features/dashboard/organisms/tour-dates/TourDateSidebar'
);

// ---------------------------------------------------------------------------
// Test fixtures
// ---------------------------------------------------------------------------

const TEST_TOUR_DATE = {
  id: '550e8400-e29b-41d4-a716-446655440000',
  profileId: 'profile_123',
  title: 'Summer Tour 2026',
  venueName: 'The Wiltern',
  city: 'Los Angeles',
  region: 'CA',
  country: 'USA',
  startDate: '2026-06-15T20:00:00Z',
  startTime: '8:00 PM',
  timezone: 'America/Los_Angeles',
  provider: 'manual' as const,
  eventType: 'tour' as const,
  confirmationStatus: 'confirmed' as const,
  reviewedAt: null,
  ticketUrl: 'https://ticketmaster.com/event/abc',
  ticketStatus: 'available' as const,
  latitude: 34.05,
  longitude: -118.24,
  externalId: null,
  endDate: null,
  lastSyncedAt: null,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

function createQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
}

function renderSidebar() {
  const queryClient = createQueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <TourDateSidebar
        tourDate={TEST_TOUR_DATE}
        profileId='profile_123'
        onClose={vi.fn()}
      />
    </QueryClientProvider>
  );
}

describe('TourDateSidebar analytics section', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows loading skeleton while analytics are loading', () => {
    mockUseTourDateAnalyticsQuery.mockReturnValue({
      data: undefined,
      isLoading: true,
      isError: false,
    });

    renderSidebar();

    expect(screen.getAllByTestId('loading-skeleton').length).toBeGreaterThan(0);
  });

  it('uses the canonical entity header for identity and overflow actions', () => {
    mockUseTourDateAnalyticsQuery.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: false,
    });

    renderSidebar();

    const rail = screen.getByTestId('tour-date-rail');
    expect(rail.querySelector('[data-layout="grid"]')).toHaveTextContent(
      'Summer Tour 2026'
    );
    expect(rail.querySelector('[data-layout="chrome"]')).toHaveClass(
      'min-h-(--app-shell-header-height)'
    );
    expect(
      screen.getByRole('button', { name: 'More actions' })
    ).toBeInTheDocument();
  });

  it('renders the shared DatePicker wired to the tour start date', () => {
    mockUseTourDateAnalyticsQuery.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: false,
    });

    renderSidebar();

    const dateTrigger = screen.getByLabelText('Date');
    expect(dateTrigger.tagName).toBe('BUTTON');
    expect(dateTrigger).toHaveAttribute('type', 'button');
    expect(dateTrigger).toHaveTextContent(/\w{3} \d{1,2}, \d{4}/);
  });

  it('shows error message when analytics fail to load', () => {
    mockUseTourDateAnalyticsQuery.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
    });

    renderSidebar();

    expect(
      screen.getByText('Unable to load analytics data.')
    ).toBeInTheDocument();
  });

  it('shows empty state when there are zero ticket clicks', () => {
    mockUseTourDateAnalyticsQuery.mockReturnValue({
      data: {
        ticketClicks: 0,
        topCities: [],
        topReferrers: [],
      },
      isLoading: false,
      isError: false,
    });

    renderSidebar();

    expect(screen.getByText(/No ticket click data yet/)).toBeInTheDocument();
    const [clicks, views, cities] = within(
      screen.getByTestId('entity-rail-stat-row')
    ).getAllByTestId('stat-tile-value');
    expect(clicks).toHaveTextContent('0');
    expect(views).toHaveTextContent('Not measured');
    expect(cities).toHaveTextContent('0');
  });

  it('shows ticket click count and city stats', () => {
    mockUseTourDateAnalyticsQuery.mockReturnValue({
      data: {
        ticketClicks: 42,
        topCities: [
          { city: 'Los Angeles', count: 15 },
          { city: 'New York', count: 10 },
        ],
        topReferrers: [{ referrer: 'instagram.com', count: 8 }],
      },
      isLoading: false,
      isError: false,
    });

    renderSidebar();

    const rail = screen.getByTestId('tour-date-rail');
    expect(rail.querySelector('[data-right-rail-workspace]')).toHaveAttribute(
      'data-surface-variant',
      'flat'
    );
    const statRow = within(screen.getByTestId('entity-rail-stat-row'));
    const [clicks, views, cities] = statRow.getAllByTestId('stat-tile-value');
    expect(clicks).toHaveTextContent('42');
    expect(views).toHaveTextContent('Not measured');
    expect(cities).toHaveTextContent('2');
    expect(cities?.parentElement).toHaveTextContent('Ranked Cities');

    // Check ranked city list
    expect(screen.getByText('Los Angeles')).toBeInTheDocument();
    expect(screen.getByText('New York')).toBeInTheDocument();

    // Check referrer list
    expect(screen.getByText('instagram.com')).toBeInTheDocument();
  });

  it('hides city list when no cities', () => {
    mockUseTourDateAnalyticsQuery.mockReturnValue({
      data: {
        ticketClicks: 5,
        topCities: [],
        topReferrers: [{ referrer: 'google.com', count: 3 }],
      },
      isLoading: false,
      isError: false,
    });

    renderSidebar();

    // Should show referrer but no city section
    expect(screen.getByText('google.com')).toBeInTheDocument();
    expect(screen.queryByText('No city data yet')).not.toBeInTheDocument();
  });
});

describe('TourDateSidebar a11y contract (JOV-8873)', () => {
  it('names the delete action explicitly', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const webRoot = process.cwd().endsWith('/apps/web')
      ? process.cwd()
      : resolve(process.cwd(), 'apps/web');
    const source = readFileSync(
      resolve(
        webRoot,
        'components/features/dashboard/organisms/tour-dates/TourDateSidebar.tsx'
      ),
      'utf8'
    );
    expect(source).toContain("aria-label='Delete Tour Date'");
  });
});
