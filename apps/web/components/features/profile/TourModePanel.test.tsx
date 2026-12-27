import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { track } from '@/lib/analytics';
import type { TourDateViewModel } from '@/lib/tour-dates/types';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { PROFILE_STORY_ARTIST } from './profile-story-fixture';
import {
  ProfileEventRows,
  TourEventAlertsAction,
  TourModePanel,
} from './TourModePanel';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn() }),
}));

vi.mock('@/hooks/useBreakpoint', () => ({
  useBreakpointDown: () => false,
}));

vi.mock('@/hooks/useUserLocation', () => ({
  useUserLocation: () => ({
    location: null,
    isLoading: false,
    error: null,
  }),
}));

const { ticketClick } = vi.hoisted(() => ({ ticketClick: vi.fn() }));

vi.mock('@/hooks/useTourDateTicketClick', () => ({
  useTourDateTicketClick: () => ticketClick,
}));

vi.mock('@/lib/analytics', () => ({ track: vi.fn() }));

vi.mock(
  '@/features/profile/artist-notifications-cta/ArtistNotificationsCTA',
  () => ({
    ArtistNotificationsCTA: ({
      triggerLabel,
      source,
    }: {
      readonly triggerLabel?: string;
      readonly source?: string;
    }) =>
      triggerLabel === 'Turn on event alerts' ? (
        <span data-testid='mock-event-alerts-cta' data-source={source}>
          {triggerLabel}
        </span>
      ) : null,
  })
);

function makeTourDate(
  overrides: Partial<TourDateViewModel> = {}
): TourDateViewModel {
  return {
    id: 'tour-1',
    profileId: 'artist-1',
    externalId: null,
    provider: 'manual',
    eventType: 'tour',
    confirmationStatus: 'confirmed',
    reviewedAt: null,
    title: null,
    startDate: '2030-08-20T20:00:00.000Z',
    startTime: null,
    timezone: 'America/Los_Angeles',
    venueName: 'The Novo',
    city: 'Los Angeles',
    region: 'CA',
    country: 'US',
    latitude: null,
    longitude: null,
    ticketUrl: 'https://tickets.example.com/the-novo',
    ticketStatus: 'available',
    lastSyncedAt: null,
    createdAt: '2026-08-14T00:00:00.000Z',
    updatedAt: '2026-08-14T00:00:00.000Z',
    ...overrides,
  };
}

describe('TourModePanel', () => {
  it('renders the upcoming show list with ticket links when dates exist', () => {
    render(
      <TourModePanel
        artist={PROFILE_STORY_ARTIST}
        tourDates={[makeTourDate()]}
      />
    );

    expect(screen.getByTestId('tour-drawer-list')).toBeInTheDocument();
    expect(screen.getByText('The Novo')).toBeInTheDocument();
    expect(
      screen.getByRole('link', {
        name: 'Tickets for The Novo, Los Angeles, CA on Aug 20',
      })
    ).toHaveAttribute('href', 'https://tickets.example.com/the-novo');
    // JOV-INV-019 image-contrast: the group label measured 4.5:1-adjacent
    // against a real photo background at text-tertiary-token; keep it on
    // text-secondary-token.
    expect(screen.getByText('Upcoming')).toHaveClass('text-secondary-token');
  });

  // JOV-4429: dates that share one ticketing URL must not collapse into a
  // duplicate "Tickets" CTA cluster — each link gets a per-event name.
  it('gives every Tickets link a unique accessible name when dates share a ticket URL', () => {
    const sharedTicketUrl = 'https://tickets.example.com/tour';
    render(
      <TourModePanel
        artist={PROFILE_STORY_ARTIST}
        tourDates={[
          makeTourDate({ ticketUrl: sharedTicketUrl }),
          makeTourDate({
            id: 'tour-2',
            startDate: '2030-08-21T20:00:00.000Z',
            venueName: 'The Wiltern',
            ticketUrl: sharedTicketUrl,
          }),
          makeTourDate({
            id: 'tour-3',
            startDate: '2030-08-22T20:00:00.000Z',
            venueName: 'Fox Theater',
            city: 'Oakland',
            ticketUrl: sharedTicketUrl,
          }),
        ]}
      />
    );

    const names = screen
      .getAllByRole('link')
      .filter(link => link.getAttribute('href') === sharedTicketUrl)
      .map(link => link.getAttribute('aria-label'));

    expect(names).toHaveLength(3);
    expect(new Set(names).size).toBe(names.length);
  });

  it('keeps the empty state quiet and cardless with the alerts CTA as the single action', () => {
    render(<TourModePanel artist={PROFILE_STORY_ARTIST} tourDates={[]} />);

    expect(screen.getByTestId('tour-drawer-content')).toBeInTheDocument();
    expect(screen.getByText('No upcoming shows')).toBeInTheDocument();
    expect(screen.queryByTestId('tour-drawer-list')).not.toBeInTheDocument();
    expect(screen.queryByText('Latest release')).not.toBeInTheDocument();
    expect(screen.queryByText('Releases')).not.toBeInTheDocument();
  });
});

describe('TourModePanel tickets and states', () => {
  it('tracks a Tickets click and hands it to the ticket-click handler', () => {
    render(
      <TourModePanel
        artist={PROFILE_STORY_ARTIST}
        tourDates={[makeTourDate()]}
      />
    );

    fireEvent.click(
      screen.getByRole('link', {
        name: 'Tickets for The Novo, Los Angeles, CA on Aug 20',
      })
    );

    expect(track).toHaveBeenCalledWith(
      'event_click',
      expect.objectContaining({
        event_id: 'tour-1',
        venue_name: 'The Novo',
        target_url: 'https://tickets.example.com/the-novo',
        current_route_tab: 'events',
      })
    );
    expect(ticketClick).toHaveBeenCalledTimes(1);
  });

  it('shows sold-out, cancelled and unticketed dates as plain text, never a link', () => {
    render(
      <TourModePanel
        artist={PROFILE_STORY_ARTIST}
        tourDates={[
          makeTourDate({ ticketUrl: null }),
          makeTourDate({ id: 'tour-2', ticketStatus: 'sold_out' }),
          makeTourDate({ id: 'tour-3', ticketStatus: 'cancelled' }),
        ]}
      />
    );

    expect(screen.queryAllByRole('link')).toHaveLength(0);
    expect(screen.getAllByText('The Novo')).toHaveLength(3);

    // The plain-text status labels hold the AA contrast floor on the media
    // stage: on-media/52 (~5.6:1 on the dark stage), not the old /38 (~3.4:1).
    for (const label of [
      screen.getByText('Sold Out'),
      ...screen.getAllByText('No Tickets'),
    ]) {
      expect(label).toHaveClass('text-on-media/52');
    }

    // A cancelled row mutes its date and venue with the same on-media/52
    // token instead of a container opacity-50: halved alpha compounds with
    // the muted tokens to ~2.2:1 and fails WCAG 2.2 AA (axe color-contrast).
    const cancelledRow = screen
      .getAllByText('No Tickets')
      .at(-1)
      ?.closest('div.grid');
    expect(cancelledRow).toBeDefined();
    expect(cancelledRow?.className).not.toContain('opacity-50');
    const cancelledVenue = cancelledRow?.querySelector('p');
    expect(cancelledVenue).toHaveClass('text-on-media/52');
    const cancelledDay = cancelledRow?.querySelector('span.tabular-nums');
    expect(cancelledDay).toHaveClass('text-on-media/52');
  });

  it('draws row text and dividers with on-media tokens, not raw white', () => {
    render(
      <TourModePanel
        artist={PROFILE_STORY_ARTIST}
        tourDates={[makeTourDate()]}
      />
    );

    const list = screen.getByTestId('tour-drawer-list');
    expect(list.innerHTML).toContain('border-on-media/[0.075]');
    expect(list.innerHTML).toContain('text-on-media/52');
    expect(list.innerHTML).not.toMatch(/\b(?:bg|text|border)-white\b/);
  });

  it('has no accessibility violations with dates and when empty', async () => {
    const { container, rerender } = render(
      <TourModePanel
        artist={PROFILE_STORY_ARTIST}
        tourDates={[
          makeTourDate(),
          makeTourDate({ id: 'tour-2', ticketStatus: 'sold_out' }),
        ]}
      />
    );
    await expectNoA11yViolations(container);

    rerender(<TourModePanel artist={PROFILE_STORY_ARTIST} tourDates={[]} />);
    await expectNoA11yViolations(container);
  });
});

describe('TourEventAlertsAction', () => {
  const sourceContext = {
    artistId: 'artist-1',
    profileId: 'artist-1',
    profileSlug: 'tim',
    currentTab: 'events',
    ctaLocation: 'events_empty_state',
    intent: 'event_alerts',
  } as const;

  it('renders the live event alerts opt-in with the empty-state source', () => {
    render(
      <TourEventAlertsAction
        artist={PROFILE_STORY_ARTIST}
        sourceContext={sourceContext}
        renderMode='interactive'
      />
    );

    expect(screen.getByTestId('mock-event-alerts-cta')).toHaveAttribute(
      'data-source',
      'events_empty_state'
    );
  });

  it('renders a disabled placeholder in previews', () => {
    render(
      <TourEventAlertsAction
        artist={PROFILE_STORY_ARTIST}
        sourceContext={sourceContext}
        renderMode='preview'
      />
    );

    const preview = screen.getByRole('button', {
      name: 'Turn on event alerts',
    });
    expect(preview).toBeDisabled();
    expect(preview).toHaveClass('min-h-8', 'before:min-h-11');
    expect(screen.queryByTestId('mock-event-alerts-cta')).toBeNull();
  });
});

it('orders phone events by date and keeps cancelled shows out of ticket links', () => {
  render(
    <ProfileEventRows
      artist={PROFILE_STORY_ARTIST}
      tourDates={[
        makeTourDate({
          id: 'later',
          venueName: 'Later show',
          startDate: '2030-09-12T20:00:00.000Z',
          ticketStatus: 'cancelled',
        }),
        makeTourDate({ startDate: '2030-08-06T20:00:00.000Z' }),
      ]}
    />
  );
  const rows = screen.getByTestId('profile-event-rows');
  expect(rows.firstElementChild).toHaveTextContent('The Novo');
  expect(rows.lastElementChild).toHaveTextContent('Cancelled');
  expect(screen.getByRole('link')).toHaveAccessibleName(
    'Tickets for The Novo, Los Angeles, CA on Aug 6'
  );
  expect(screen.queryByText('Upcoming')).not.toBeInTheDocument();
});
