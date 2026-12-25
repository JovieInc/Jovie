import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ProfileEventRows,
  TourDrawerContent,
  TourModePanel,
} from '@/components/features/profile/TourModePanel';
import {
  formatDay,
  formatMonth,
} from '@/features/profile/templates/profile-desktop-format';
import type { TourDateViewModel } from '@/lib/tour-dates/types';
import type { Artist } from '@/types/db';

const { replaceMock, ticketClickMock } = vi.hoisted(() => ({
  replaceMock: vi.fn(),
  ticketClickMock: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: replaceMock }),
}));

vi.mock('@/hooks/useBreakpoint', () => ({
  useBreakpointDown: () => false,
}));

// Default: no location
const locationMock = vi.hoisted(() => ({
  location: null as { latitude: number; longitude: number } | null,
  isLoading: false,
  error: null as string | null,
}));

vi.mock('@/hooks/useUserLocation', () => ({
  useUserLocation: () => locationMock,
}));

vi.mock('@/hooks/useTourDateTicketClick', () => ({
  useTourDateTicketClick: () => ticketClickMock,
}));

// Mock ArtistNotificationsCTA to avoid deep dependency tree
vi.mock(
  '@/features/profile/artist-notifications-cta/ArtistNotificationsCTA',
  () => ({
    ArtistNotificationsCTA: ({
      source,
      triggerClassName,
      triggerLabel,
    }: {
      source?: string;
      triggerClassName?: string;
      triggerLabel?: string;
      forceExpanded?: boolean;
      hideListenFallback?: boolean;
      artist: Artist;
    }) => (
      <button
        type='button'
        className={triggerClassName}
        data-testid='mock-notifications-cta'
        data-source={source}
      >
        {triggerLabel ?? 'Subscribe CTA'}
      </button>
    ),
  })
);

const artist: Artist = {
  id: 'artist-1',
  owner_user_id: 'user-1',
  handle: 'timwhite',
  spotify_id: '4u',
  name: 'Tim White',
  image_url: 'https://example.com/avatar.jpg',
  tagline: 'Artist',
  theme: {},
  settings: { hide_branding: false },
  spotify_url: null,
  apple_music_url: null,
  youtube_url: null,
  published: true,
  is_verified: true,
  is_featured: false,
  marketing_opt_out: false,
  created_at: '2024-01-01T00:00:00Z',
};

const londonDate: TourDateViewModel = {
  id: 'tour-london',
  profileId: 'profile-1',
  externalId: null,
  provider: 'manual',
  title: null,
  startDate: '2026-04-25T00:00:00.000Z',
  startTime: null,
  timezone: null,
  venueName: 'The O2',
  city: 'London',
  region: null,
  country: 'UK',
  latitude: 51.503,
  longitude: 0.003,
  ticketUrl: 'https://tickets.example.com/london',
  ticketStatus: 'available',
  lastSyncedAt: null,
  createdAt: '2026-04-01T00:00:00.000Z',
  updatedAt: '2026-04-01T00:00:00.000Z',
};

const nycDate: TourDateViewModel = {
  id: 'tour-nyc',
  profileId: 'profile-1',
  externalId: null,
  provider: 'manual',
  title: null,
  startDate: '2026-05-01T00:00:00.000Z',
  startTime: null,
  timezone: null,
  venueName: 'Madison Square Garden',
  city: 'New York',
  region: 'NY',
  country: 'US',
  latitude: 40.7505,
  longitude: -73.9934,
  ticketUrl: 'https://tickets.example.com/nyc',
  ticketStatus: 'available',
  lastSyncedAt: null,
  createdAt: '2026-04-01T00:00:00.000Z',
  updatedAt: '2026-04-01T00:00:00.000Z',
};

describe('TourModePanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    locationMock.location = null;
    locationMock.isLoading = false;
    locationMock.error = null;
  });

  it('renders a clickable ticket link for available dates', () => {
    render(<TourModePanel artist={artist} tourDates={[londonDate]} />);

    const ticketLink = screen.getByRole('link', {
      name: 'Tickets for The O2, London, UK on Apr 25',
    });
    expect(ticketLink).toHaveAttribute('href', londonDate.ticketUrl);

    ticketLink.addEventListener('click', event => event.preventDefault());
    fireEvent.click(ticketLink);
    expect(ticketClickMock).toHaveBeenCalledTimes(1);
  });

  describe('show dates read on the venue calendar day (A027)', () => {
    const at = (
      startDate: string,
      timezone: string | null
    ): TourDateViewModel => ({
      ...londonDate,
      id: `tour-${startDate}-${timezone}`,
      startDate,
      timezone,
    });
    const dateBox = () => {
      const link = screen.getByRole('link', { name: /^Tickets for The O2/ });
      const row = link.parentElement as HTMLElement;
      return within(row).getByText(/^[A-Z][a-z]{2}$/)
        .parentElement as HTMLElement;
    };

    it.each([
      ['2026-12-30T04:00:00Z', 'America/Los_Angeles', 'Dec', '29'],
      ['2026-12-29T16:00:00Z', 'Asia/Tokyo', 'Dec', '30'],
      ['2026-12-29T16:00:00Z', null, 'Dec', '29'],
    ])('%s in %s reads %s %s', (startDate, timezone, month, day) => {
      render(
        <TourModePanel artist={artist} tourDates={[at(startDate, timezone)]} />
      );
      expect(dateBox()).toHaveTextContent(`${month}${day}`);
      expect(
        screen.getByRole('link', {
          name: `Tickets for The O2, London, UK on ${month} ${day}`,
        })
      ).toBeInTheDocument();
      expect(formatMonth(startDate, timezone)).toBe(month);
      expect(formatDay(startDate, timezone)).toBe(day);
    });

    it('ignores the viewer time zone', () => {
      const previous = process.env.TZ;
      process.env.TZ = 'Pacific/Kiritimati';
      try {
        render(
          <TourModePanel
            artist={artist}
            tourDates={[at('2026-12-30T04:00:00Z', 'America/Los_Angeles')]}
          />
        );
        expect(dateBox()).toHaveTextContent('Dec29');
      } finally {
        process.env.TZ = previous;
      }
    });
  });

  // State 3: No dates at all
  it('renders empty state when no tour dates', () => {
    render(<TourModePanel artist={artist} tourDates={[]} />);
    expect(screen.getByTestId('tour-drawer-content')).toBeInTheDocument();
    expect(screen.getByText('No upcoming shows')).toBeInTheDocument();
    expect(screen.getByTestId('mock-notifications-cta')).toHaveAttribute(
      'data-source',
      'events_empty_state'
    );
    const notificationsCta = screen.getByTestId('mock-notifications-cta');
    // Walk 2026-11-09: same flat glass pill and sentence case as Get updates.
    expect(notificationsCta).toHaveClass(
      'profile-glass-pill',
      'profile-glass-pill--flat'
    );
    expect(notificationsCta).toHaveTextContent('Turn on event alerts');
    expect(notificationsCta).toHaveClass('h-auto', 'min-h-7');
    expect(notificationsCta).toHaveClass(
      'before:h-full',
      'before:min-h-11',
      'before:min-w-11'
    );
    for (const fixedHeight of ['h-7', 'h-11', 'h-11!', 'h-12']) {
      expect(notificationsCta).not.toHaveClass(fixedHeight);
    }
  });

  it('keeps the preview empty-state action growable with 28px and 44px minima', () => {
    render(
      <TourDrawerContent artist={artist} tourDates={[]} renderMode='preview' />
    );

    const previewCta = screen.getByRole('button', {
      name: 'Turn on event alerts',
    });
    expect(previewCta).toHaveClass('h-auto', 'min-h-7');
    expect(previewCta).toHaveClass(
      'before:h-full',
      'before:min-h-11',
      'before:min-w-11'
    );
    for (const fixedHeight of ['h-7', 'h-11', 'h-11!', 'h-12']) {
      expect(previewCta).not.toHaveClass(fixedHeight);
    }
  });

  it('renders a cardless full-plane events empty state without music leakage', () => {
    render(<TourModePanel artist={artist} tourDates={[]} />);

    expect(
      screen.getByTestId('profile-primary-tab-events-empty')
    ).toBeInTheDocument();
    expect(screen.getByTestId('profile-primary-tab-events-empty').tagName).toBe(
      'OUTPUT'
    );
    const heading = screen.getByText('No upcoming shows');
    expect(heading).toHaveClass('text-primary-token');
    expect(
      screen.getByText('Get alerted when shows are announced.')
    ).toBeVisible();
    expect(screen.queryByText('Latest release')).not.toBeInTheDocument();
    expect(screen.queryByText('Releases')).not.toBeInTheDocument();
  });

  it('renders the styled all-shows list when no geolocation is available', () => {
    locationMock.error = 'Location denied';
    render(<TourModePanel artist={artist} tourDates={[londonDate, nycDate]} />);

    expect(screen.getByTestId('tour-drawer-list')).toBeInTheDocument();
    expect(screen.getByText('The O2')).toBeInTheDocument();
    expect(screen.getByText('Madison Square Garden')).toBeInTheDocument();
    expect(screen.getByText('Upcoming')).toBeInTheDocument();
  });

  it('renders a nearby group before upcoming shows when the user has nearby dates', () => {
    locationMock.location = { latitude: 51.507, longitude: -0.128 }; // London
    render(<TourModePanel artist={artist} tourDates={[londonDate, nycDate]} />);

    expect(screen.getByText('Nearby')).toBeInTheDocument();
    expect(screen.getByText('Upcoming')).toBeInTheDocument();
    expect(screen.getByText('The O2')).toBeInTheDocument();
    expect(screen.getByText('Madison Square Garden')).toBeInTheDocument();
  });

  it('hides the nearby group when no nearby dates exist', () => {
    locationMock.location = { latitude: 0, longitude: -160 };
    render(<TourModePanel artist={artist} tourDates={[londonDate, nycDate]} />);

    expect(screen.getByText('Upcoming')).toBeInTheDocument();
    expect(screen.queryByText('Nearby')).not.toBeInTheDocument();
    expect(screen.getByText('The O2')).toBeInTheDocument();
    expect(
      screen.queryByTestId('mock-notifications-cta')
    ).not.toBeInTheDocument();
  });

  it('shows the same list while geolocation is loading', () => {
    locationMock.isLoading = true;
    render(<TourModePanel artist={artist} tourDates={[londonDate, nycDate]} />);

    expect(screen.getByTestId('tour-drawer-list')).toBeInTheDocument();
    expect(screen.getByText('The O2')).toBeInTheDocument();
  });

  it('renders date box with month and day', () => {
    render(<TourModePanel artist={artist} tourDates={[londonDate]} />);

    expect(screen.getByText('Apr')).toBeInTheDocument();
    expect(screen.getByText('25')).toBeInTheDocument();
  });
});

it('keeps Tickets on the full event row and labels sold out dates without a link', () => {
  render(
    <ProfileEventRows
      artist={artist}
      tourDates={[{ ...nycDate, ticketStatus: 'sold_out' }, londonDate]}
    />
  );
  const tickets = screen.getByRole('link', { name: /Tickets for The O2/ });
  expect(tickets).toHaveAttribute('href', londonDate.ticketUrl);
  fireEvent.click(tickets);
  expect(ticketClickMock).toHaveBeenCalled();
  expect(screen.getByText('Sold Out').closest('a')).toBeNull();
  expect(screen.getAllByRole('link')).toHaveLength(1);
});
