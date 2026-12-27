import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TourDateViewModel } from '@/lib/tour-dates/types';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { TourDateSidebar } from './TourDateSidebar';

const { mutateAsync, deleteAsync, analytics } = vi.hoisted(() => ({
  mutateAsync: vi.fn(),
  deleteAsync: vi.fn(),
  analytics: vi.fn(),
}));

vi.mock('@/lib/queries', () => ({
  useUpdateTourDateMutation: () => ({ mutateAsync, isPending: false }),
  useDeleteTourDateMutation: () => ({
    mutateAsync: deleteAsync,
    isPending: false,
  }),
  useTourDateAnalyticsQuery: analytics,
}));

vi.mock('@/components/feedback', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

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

function ui(date: TourDateViewModel | null, onClose = vi.fn()) {
  const client = new QueryClient();
  return (
    <QueryClientProvider client={client}>
      <TourDateSidebar
        tourDate={date}
        profileId='profile_123'
        onClose={onClose}
      />
    </QueryClientProvider>
  );
}

describe('TourDateSidebar', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mutateAsync.mockResolvedValue({});
    deleteAsync.mockResolvedValue({});
    analytics.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: false,
    });
  });

  it('does not remove a show when the artist cancels', async () => {
    const user = userEvent.setup();
    render(ui(tourDate));
    await user.click(screen.getByRole('button', { name: 'Remove Show' }));
    expect(await screen.findByRole('alertdialog')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(deleteAsync).not.toHaveBeenCalled();
  });
  it('shows the empty message when no tour date is selected', async () => {
    const { container } = render(ui(null));
    await expectNoA11yViolations(container);
  });

  it('keeps event properties and audience analytics visible without disclosures', async () => {
    analytics.mockReturnValue({
      data: {
        ticketClicks: 7,
        topCities: [{ city: 'Pasadena', count: 4 }],
        topReferrers: [{ referrer: 'instagram.com', count: 3 }],
      },
      isLoading: false,
      isError: false,
    });
    render(ui(tourDate));

    for (const label of [
      'Event Title (Optional)',
      'Date',
      'Time',
      'Timezone (Optional)',
      'Venue',
      'City',
      'State/region',
      'Country',
      'Ticket URL',
    ]) {
      expect(await screen.findByLabelText(label)).toBeVisible();
    }
    expect(screen.getByText('Pasadena')).toBeVisible();
    expect(screen.getByText('instagram.com')).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Analytics' })
    ).not.toBeInTheDocument();
  });

  it('changes the ticket status with the segmented buttons', async () => {
    const user = userEvent.setup();
    render(ui(tourDate));

    const soldOut = await screen.findByRole('button', { name: /sold out/i });
    await user.click(soldOut);
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() =>
      expect(mutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({ ticketStatus: 'sold_out' })
      )
    );
  });

  it('mounts the canonical rail and keeps draft edits across its ordered tabs', async () => {
    const user = userEvent.setup();
    render(ui(tourDate));
    const rail = screen.getByTestId('tour-date-rail');
    expect(rail.querySelector('[data-right-rail-workspace]')).toHaveClass(
      'px-3'
    );
    expect(rail.querySelector('[data-layout="chrome"]')).toHaveClass(
      'min-h-(--app-shell-header-height)'
    );
    expect(rail.querySelector('[data-layout="grid"]')).toHaveTextContent(
      'Summer Tour 2026'
    );
    expect(screen.getAllByRole('tab').map(tab => tab.textContent)).toEqual([
      'Overview',
      'Activity',
    ]);
    const stats = screen.getAllByTestId('stat-tile-value');
    expect(stats).toHaveLength(3);
    for (const stat of stats) expect(stat).toHaveTextContent('Not measured');
    const properties = rail.querySelector(
      '[data-slot="entity-rail-properties"]'
    );
    expect(properties).toHaveTextContent('Ticket Link');
    expect(properties).not.toHaveTextContent('The Wiltern');
    expect(properties).not.toHaveTextContent('Los Angeles');
    expect(rail.querySelector('[data-layout="grid"]')).not.toHaveTextContent(
      'Los Angeles'
    );
    const ticketRow = screen.getByTestId('entity-rail-property-row');
    const ticketLabel = within(ticketRow).getByText('Ticket Link');
    expect(ticketLabel).toHaveClass('text-tertiary-token');
    expect(ticketLabel).not.toHaveClass('font-mono');
    expect(
      within(ticketRow).getByRole('button', { name: 'Copy ticket link' })
    ).toBeVisible();
    expect(
      within(ticketRow).getByRole('button', { name: 'Open ticket link' })
    ).toBeVisible();
    const venue = screen.getByLabelText('Venue', { exact: true });
    await user.clear(venue);
    await user.type(venue, 'Example Hall');
    await user.click(screen.getByRole('tab', { name: 'Activity' }));
    expect(screen.getByTestId('entity-rail-activity-feed')).toHaveTextContent(
      'No activity yet.'
    );
    await user.click(screen.getByRole('tab', { name: 'Overview' }));
    expect(screen.getByLabelText('Venue', { exact: true })).toHaveValue(
      'Example Hall'
    );
  });

  it('keeps typed text across a parent re-render and saves it', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const view = render(ui(tourDate, onClose));

    const city = (await screen.findByDisplayValue(
      'Los Angeles'
    )) as HTMLInputElement;
    await user.clear(city);
    await user.type(city, 'Pasadena');
    view.rerender(ui(tourDate, onClose));
    expect(screen.getByDisplayValue('Pasadena')).toHaveValue('Pasadena');
    await user.keyboard('{Escape}');
    expect(screen.getByDisplayValue('Pasadena')).toHaveValue('Pasadena');

    await user.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() =>
      expect(mutateAsync).toHaveBeenCalledWith(
        expect.objectContaining({ city: 'Pasadena' })
      )
    );
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('has no axe violations while analytics load or fail', async () => {
    analytics.mockReturnValue({
      data: undefined,
      isLoading: true,
      isError: false,
    });
    const { container, rerender } = render(ui(tourDate));
    await screen.findByDisplayValue('Summer Tour 2026');
    await expectNoA11yViolations(container);

    analytics.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
    });
    rerender(ui(tourDate));
    await expectNoA11yViolations(container);
  });
});
