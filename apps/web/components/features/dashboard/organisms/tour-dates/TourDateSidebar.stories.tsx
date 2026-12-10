import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, fn, within } from 'storybook/test';
import { queryKeys } from '@/lib/queries/keys';
import type { TourDateViewModel } from '@/lib/tour-dates/types';
import { TourDateSidebar } from './TourDateSidebar';

const storyQueryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: false, staleTime: Number.POSITIVE_INFINITY },
  },
});

const tourDate: TourDateViewModel = {
  id: '550e8400-e29b-41d4-a716-446655440000',
  profileId: 'profile_123',
  externalId: null,
  provider: 'manual',
  eventType: 'tour',
  confirmationStatus: 'confirmed',
  reviewedAt: null,
  title: 'Summer Tour 2026',
  startDate: '2026-06-15T20:00:00Z',
  startTime: '8:00 PM',
  timezone: 'America/Los_Angeles',
  venueName: 'The Wiltern',
  city: 'Los Angeles',
  region: 'CA',
  country: 'USA',
  latitude: 34.05,
  longitude: -118.24,
  ticketUrl: 'https://ticketmaster.com/event/abc',
  ticketStatus: 'available',
  lastSyncedAt: null,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

storyQueryClient.setQueryData(queryKeys.tourDates.analytics(tourDate.id), {
  ticketClicks: 28,
  topCities: [{ city: 'Pasadena', count: 9 }],
  topReferrers: [{ referrer: 'example.com', count: 5 }],
});

const meta = {
  title: 'Features/Dashboard/TourDates/TourDateSidebar',
  component: TourDateSidebar,
  parameters: {
    jovie: {
      uncoveredProps: ['isLoading'],
    },
  },
  args: {
    tourDate,
    profileId: 'profile_123',
    onClose: fn(),
  },
  decorators: [
    Story => (
      <QueryClientProvider client={storyQueryClient}>
        <Story />
      </QueryClientProvider>
    ),
  ],
} satisfies Meta<typeof TourDateSidebar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Selected: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement.ownerDocument.body);
    const rail = canvas.getByTestId('tour-date-rail');
    await expect(rail.querySelector('[data-layout="grid"]')).toHaveTextContent(
      'Summer Tour 2026'
    );
    const stats = canvas.getAllByTestId('stat-tile-value');
    await expect(stats).toHaveLength(3);
    await expect(stats[0]).toHaveTextContent('28');
    await expect(stats[1]).toHaveTextContent('Not measured');
    await expect(stats[2]).toHaveTextContent('1');
    await expect(canvas.getByRole('tab', { name: 'Overview' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await expect(canvas.getByLabelText('Venue')).toBeVisible();
    await expect(canvas.getByLabelText('Ticket URL')).toBeVisible();
    await expect(canvas.getByText('Pasadena')).toBeInTheDocument();
    await expect(canvas.getByText('example.com')).toBeInTheDocument();
    await expect(
      canvas.queryByRole('button', { name: 'Analytics' })
    ).not.toBeInTheDocument();
  },
};

export const Empty: Story = {
  args: {
    tourDate: null,
  },
};

export const LongContentVenue: Story = {
  args: {
    tourDate: {
      ...tourDate,
      title:
        'The Extended Anniversary World Tour With Special Guests And Orchestra',
      venueName:
        'The Grand Municipal Auditorium And Convention Centre At Riverside',
    },
  },
};

export const PartialNoTicketLink: Story = {
  args: {
    tourDate: { ...tourDate, ticketUrl: null, region: null, startTime: null },
  },
};
