import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CookieBannerSection } from '@/components/organisms/CookieBannerSection';
import { StaticArtistPage } from '@/features/profile/StaticArtistPage';
import type { PublicContact } from '@/types/contacts';
import type { Artist, LegacySocialLink } from '@/types/db';

vi.mock('@/lib/cookies/consent', () => ({
  saveConsent: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('next/dynamic', () => {
  return {
    default: (
      loader: () => Promise<
        | React.ComponentType<Record<string, unknown>>
        | { default: React.ComponentType<Record<string, unknown>> }
      >
    ) => {
      const Lazy = React.lazy(async () => {
        const loaded = await loader();
        if (typeof loaded === 'function') {
          return { default: loaded };
        }
        return loaded;
      });
      return function DynamicProfileChunk(props: Record<string, unknown>) {
        return React.createElement(
          React.Suspense,
          { fallback: null },
          React.createElement(Lazy, props)
        );
      };
    },
  };
});

vi.mock('next/link', () => ({
  default: ({
    children,
    href,
    prefetch: _prefetch,
    ...props
  }: {
    readonly children: React.ReactNode;
    readonly href: string;
    readonly prefetch?: boolean;
  }) => React.createElement('a', { href, ...props }, children),
}));

vi.mock('@/hooks/useIsAuthenticated', () => ({
  useIsAuthenticated: () => false,
}));

vi.mock('@/lib/queries/useNotificationStatusQuery', () => {
  const mutation = () => ({
    mutate: vi.fn(),
    mutateAsync: vi.fn(),
    isPending: false,
  });
  return {
    useNotificationStatusQuery: () => ({ data: null, isLoading: false }),
    useSubscribeNotificationsMutation: mutation,
    useUnsubscribeNotificationsMutation: mutation,
    useUpdateContentPreferencesMutation: mutation,
    useUpdateSubscriberNameMutation: mutation,
    useUpdateSubscriberBirthdayMutation: mutation,
    useVerifyEmailOtpMutation: mutation,
  };
});

vi.mock('@/hooks/useClerkSafe', () => ({
  useUserSafe: () => ({ user: null, isLoaded: true, isSignedIn: false }),
}));

vi.mock('@/lib/hooks/useNotifications', () => ({
  useNotifications: () => ({ success: vi.fn() }),
}));

vi.mock('@/lib/dsp', () => ({
  sortDSPsByGeoPopularity: (dsps: unknown[]) => dsps,
  sortDSPsForDevice: (dsps: unknown[]) => dsps,
}));

vi.mock('@/lib/profile-dsps', () => ({
  getCanonicalProfileDSPs: () => [],
}));

vi.mock('@/features/profile/artist-contacts-button/useArtistContacts', () => ({
  useArtistContacts: () => ({
    available: [],
    primaryChannel: (contact: PublicContact) => contact.channels[0],
    isEnabled: true,
    getActionHref: () => 'mailto:book@example.com',
    trackAction: () => {},
  }),
}));

vi.mock('@/components/organisms/profile-shell/useProfileShell', () => ({
  useProfileShell: () => ({
    notificationsContextValue: {
      subscribedChannels: {},
      subscriptionDetails: {},
      setSubscribedChannels: vi.fn(),
      setSubscriptionDetails: vi.fn(),
      setState: vi.fn(),
    },
    notificationsController: { contentPreferences: null },
  }),
}));

const artist = {
  id: 'artist-1',
  owner_user_id: 'user-1',
  name: 'Tim White',
  handle: 'timwhite',
  spotify_id: '',
  location: null,
  hometown: null,
  career_highlights: null,
  is_verified: false,
  active_since_year: null,
  published: true,
  is_featured: false,
  marketing_opt_out: false,
  created_at: '2026-01-01T00:00:00.000Z',
} satisfies Artist;

const contacts = [
  {
    id: 'contact-1',
    role: 'bookings',
    roleLabel: 'Booking',
    territorySummary: 'Worldwide',
    territoryCount: 1,
    secondaryLabel: 'book@example.com',
    channels: [{ type: 'email' as const, encoded: 'book@example.com' }],
  },
] satisfies PublicContact[];

const socialLinks = [
  {
    platform: 'venmo',
    url: 'https://venmo.com/u/timwhite',
  },
] as LegacySocialLink[];

function installMatchMedia(desktop: boolean) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches:
      desktop &&
      (query === '(min-width: 768px)' || query === '(min-width: 1180px)'),
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })) as typeof window.matchMedia;
}

describe('live public profile lock', () => {
  beforeEach(() => {
    installMatchMedia(false);
    Object.defineProperty(document, 'cookie', {
      configurable: true,
      writable: true,
      value: 'jv_cc_required=1',
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('renders the public profile route entry and every locked journey', async () => {
    render(
      <>
        <StaticArtistPage
          mode='profile'
          artist={artist}
          socialLinks={socialLinks}
          contacts={contacts}
          subtitle='Music, releases & updates'
          showBackButton={false}
          showPayButton
          allowFanCapture
        />
        <CookieBannerSection testOnlyPathname='/timwhite' />
      </>
    );

    expect(screen.getByTestId('public-profile-layout-shell')).toHaveAttribute(
      'data-layout',
      'compact'
    );
    // The desktop surface is server-rendered (hidden) on mobile (JOV-6452);
    // jsdom ignores the CSS that hides it, so scope to the compact slot.
    const compact = within(
      screen
        .getByTestId('public-profile-layout-shell')
        .querySelector('.public-profile-layout-compact-slot') as HTMLElement
    );
    // JOV-14241: empty Events is omitted from the tab strip. JOV-17949: no
    // releases means no shelf, so Home and Music stay hidden.
    expect(compact.getByRole('button', { name: 'About' })).toBeInTheDocument();
    // CSS shows one menu: the tab bar's on phones, the header's from md up.
    const phoneMenu = compact
      .getAllByRole('button', { name: 'Menu' })
      .find(button => button.closest('.profile-tab-strip')) as HTMLElement;
    expect(phoneMenu).toBeInTheDocument();
    for (const label of ['Home', 'Events', 'Music']) {
      expect(
        compact.queryByRole('button', { name: label })
      ).not.toBeInTheDocument();
    }

    fireEvent.click(phoneMenu);
    const actions = within(
      await screen.findByRole('group', { name: 'Profile Actions' })
    );
    expect(
      actions.getByRole('button', { name: 'Share Profile' })
    ).toBeInTheDocument();
    expect(actions.getByRole('button', { name: 'Pay' })).toBeInTheDocument();
    expect(
      actions.getByRole('button', { name: 'Contact' })
    ).toBeInTheDocument();
    expect(
      actions.queryByRole('button', { name: /credits/i })
    ).not.toBeInTheDocument();

    fireEvent.click(actions.getByRole('button', { name: 'Pay' }));
    expect(
      await screen.findByRole('button', { name: 'Other' })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    cleanup();
    render(<CookieBannerSection testOnlyPathname='/timwhite' />);
    expect(
      screen.getByRole('complementary', { name: 'Cookie Consent' })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Customize' }));
    expect(
      await screen.findByText('Manage your cookie preferences')
    ).toBeInTheDocument();
    cleanup();
    installMatchMedia(true);
    render(
      <StaticArtistPage
        mode='profile'
        artist={artist}
        socialLinks={socialLinks}
        contacts={contacts}
        subtitle='Music, releases & updates'
        showBackButton={false}
        showPayButton
        allowFanCapture
      />
    );
    await waitFor(() => {
      expect(screen.getByTestId('public-profile-layout-shell')).toHaveAttribute(
        'data-layout',
        'desktop'
      );
      // With no releases the subscribe CTA is the hero action, so the Get
      // updates row stays out (one entry, JOV-14241). The old assertion
      // matched a hidden side-rail copy, not anything a visitor could see.
      expect(
        screen.getByTestId('profile-desktop-action-row')
      ).toBeInTheDocument();
      expect(
        screen.queryByTestId('profile-desktop-get-updates')
      ).not.toBeInTheDocument();
      // JOV-14241: empty Events card and nav stay hidden.
      expect(screen.queryByText('Events')).not.toBeInTheDocument();
      expect(screen.getAllByText('About').length).toBeGreaterThan(0);
    });
    // Credits belong to one release: the artist menu never offers them.
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
    await screen.findByRole('button', { name: 'Share Profile' });
    expect(
      screen.queryByRole('button', { name: /credits/i })
    ).not.toBeInTheDocument();

    const pageSource = readFileSync(
      path.resolve(process.cwd(), 'app/[username]/page.tsx'),
      'utf8'
    );
    expect(pageSource).toContain('<StaticArtistPage');
    expect(pageSource).not.toContain('PublicProfileTemplate');
    expect(pageSource).not.toContain('PublicProfileTemplateV2');
    expect(pageSource).not.toContain('AnimatedArtistPage');
  });
});
