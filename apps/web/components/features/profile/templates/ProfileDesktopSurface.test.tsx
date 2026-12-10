// Drift T2.1: IconButton alias retirement — callsite migration coverage.
import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  HOMEPAGE_PROFILE_PREVIEW_DRAWER_RELEASES,
  HOMEPAGE_PROFILE_PREVIEW_RELEASES,
} from '@/components/features/home/homepage-profile-preview-fixture';
import { getClaimProfileIntent } from '@/data/marketingCtaIntents';
import type { TourDateViewModel } from '@/lib/tour-dates/types';
import {
  DISCORD_PROFILE_LINK,
  SPOTIFY_PROFILE_DSP,
} from '@/tests/fixtures/profile-destinations';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import type { PublicContact } from '@/types/contacts';
import type { Artist, LegacySocialLink } from '@/types/db';
import type { NotificationContentType } from '@/types/notifications';
import {
  PROFILE_LISTEN_DESKTOP_GRID_CLASSNAME,
  PROFILE_LISTEN_DSP_COLUMN_CLASSNAME,
  PROFILE_LISTEN_RELEASES_COLUMN_CLASSNAME,
  ProfileDesktopSurface,
} from './ProfileDesktopSurface';

vi.mock('next/link', () => ({
  default: ({
    children,
    href,
    ...props
  }: {
    readonly children: React.ReactNode;
    readonly href: string;
    readonly [key: string]: unknown;
  }) => React.createElement('a', { href, ...props }, children),
}));

vi.mock('@/components/atoms/ImageWithFallback', () => ({
  ImageWithFallback: ({
    alt,
    src,
    fill: _fill,
    priority,
    fallbackVariant: _fallbackVariant,
    fallbackClassName: _fallbackClassName,
    ...props
  }: {
    readonly alt: string;
    readonly src?: string | null;
    readonly fill?: boolean;
    readonly priority?: boolean;
    readonly fallbackVariant?: string;
    readonly fallbackClassName?: string;
    readonly [key: string]: unknown;
  }) =>
    React.createElement('img', {
      alt,
      src: src ?? undefined,
      ...props,
      'data-priority': priority ? 'true' : 'false',
    }),
}));

vi.mock('@/components/atoms/SocialIcon', () => ({
  SocialIcon: (props: Record<string, unknown>) =>
    React.createElement('svg', props),
}));

vi.mock('@/components/atoms/BrandLogo', () => ({
  BrandLogo: () => <div data-testid='mock-brand-logo'>Jovie</div>,
}));

vi.mock('@/features/profile/artist-contacts-button/useArtistContacts', () => ({
  useArtistContacts: () => ({
    available: [],
    primaryChannel: () => null,
    isEnabled: false,
  }),
}));

vi.mock(
  '@/features/profile/artist-notifications-cta/ProfileInlineNotificationsCTA',
  () => ({
    ProfileInlineNotificationsCTA: () => (
      <button type='button' data-testid='mock-desktop-alerts-cta'>
        Alerts CTA
      </button>
    ),
  })
);

vi.mock('@/features/profile/ProfileUnifiedDrawer', () => ({
  ProfileUnifiedDrawer: ({
    open,
    presentation,
    creditSegments,
    onOpenReleaseCredits,
  }: {
    readonly open: boolean;
    readonly presentation?: string;
    readonly creditSegments?: readonly { readonly type: string }[];
    readonly onOpenReleaseCredits?: () => void;
  }) => (
    <div
      data-testid='mock-desktop-drawer'
      data-open={String(open)}
      data-presentation={presentation ?? 'standalone'}
      data-credit-segments={(creditSegments ?? [])
        .map(segment => segment.type)
        .join('|')}
      data-release-credits={onOpenReleaseCredits ? 'true' : 'false'}
    />
  ),
}));

vi.mock('@/features/profile/StaticListenInterface', () => ({
  StaticListenInterface: ({
    dspsOverride = [],
  }: {
    readonly dspsOverride?: ReadonlyArray<{ readonly name: string }>;
  }) => (
    <div data-testid='mock-static-listen-interface'>
      {dspsOverride.map(dsp => (
        <button key={dsp.name} type='button'>
          {dsp.name}
        </button>
      ))}
    </div>
  ),
}));

const mockGetCanonicalProfileDSPs = vi.hoisted(() => vi.fn());

vi.mock('@/lib/profile-dsps', () => ({
  getCanonicalProfileDSPs: () => mockGetCanonicalProfileDSPs(),
}));

vi.mock('@/lib/dsp', () => ({
  sortDSPsByGeoPopularity: (value: unknown) => value,
}));

const mockUseIsAuthenticated = vi.hoisted(() => vi.fn(() => false));

vi.mock('@/hooks/useIsAuthenticated', () => ({
  useIsAuthenticated: () => mockUseIsAuthenticated(),
}));

const artist = {
  id: 'artist-1',
  owner_user_id: 'user-1',
  name: 'Tim White',
  handle: 'timwhite',
  spotify_id: '4u',
  image_url: 'https://example.com/tim.jpg',
  tagline: 'Producer, songwriter, and after-hours romantic.',
  location: null,
  hometown: null,
  career_highlights: null,
  is_verified: true,
  active_since_year: null,
  published: true,
  is_featured: false,
  marketing_opt_out: false,
  created_at: '2026-04-24T00:00:00.000Z',
  settings: {
    heroRoleLabel: 'DJ / PRODUCER',
  },
} satisfies Artist;

const contacts = [] satisfies PublicContact[];

const contentPrefs: Record<NotificationContentType, boolean> = {
  newMusic: true,
  tourDates: false,
  merch: false,
  general: false,
};

const upcomingShowFixture = {
  id: 'show-1',
  profileId: artist.id,
  externalId: null,
  provider: 'manual',
  eventType: 'tour',
  confirmationStatus: 'confirmed',
  reviewedAt: '2026-01-01T00:00:00.000Z',
  title: null,
  venueName: 'The Echo',
  city: 'Los Angeles',
  region: 'CA',
  country: 'US',
  startDate: '2026-10-20',
  startTime: null,
  timezone: null,
  latitude: null,
  longitude: null,
  ticketUrl: 'https://tickets.example.com/show-1',
  ticketStatus: 'available',
  lastSyncedAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
} satisfies TourDateViewModel;

function renderDesktopSurface(
  props: Partial<React.ComponentProps<typeof ProfileDesktopSurface>> = {},
  after?: React.ReactNode
) {
  return render(
    <>
      <ProfileDesktopSurface
        artist={artist}
        socialLinks={[]}
        contacts={contacts}
        drawerOpen={false}
        drawerView='menu'
        activeMode='profile'
        onDrawerOpenChange={vi.fn()}
        onDrawerViewChange={vi.fn()}
        onOpenMenu={vi.fn()}
        onPlayClick={vi.fn()}
        profileHref='/timwhite'
        {...props}
      />
      {after}
    </>
  );
}

describe('ProfileDesktopSurface', () => {
  beforeEach(() => {
    mockUseIsAuthenticated.mockReturnValue(false);
    mockGetCanonicalProfileDSPs.mockReturnValue([SPOTIFY_PROFILE_DSP]);
  });

  it.each(['profile', 'listen', 'tour', 'about'] as const)(
    'has no axe violations on the %s tab',
    async activeMode => {
      const { container } = renderDesktopSurface({ activeMode });
      await expectNoA11yViolations(container);
    }
  );

  it('keeps the portrait decorative and puts the latest public release and Listen beside it', () => {
    renderDesktopSurface({
      latestRelease: {
        title: 'Never Say A Word',
        slug: 'never-say-a-word',
        artworkUrl: 'https://example.com/release.jpg',
        releaseDate: '2026-01-01T00:00:00.000Z',
        releaseType: 'single',
      },
      profileSettings: { showOldReleases: true },
    });

    const portrait = screen.getByTestId('profile-desktop-cover');
    expect(portrait).toHaveAttribute('aria-hidden', 'true');
    expect(within(portrait).queryByTestId('profile-header')).toBeNull();
    const caption = within(screen.getByTestId('profile-desktop-caption'));
    expect(caption.getByRole('link', { name: 'Tim White' })).toHaveAttribute(
      'href',
      '/timwhite'
    );
    expect(
      caption.getByRole('img', { name: 'Verified Jovie Profile' })
    ).toBeVisible();
    expect(caption.getByText('Never Say A Word')).toBeVisible();
    expect(caption.getByRole('button', { name: 'Listen' })).toBeVisible();
  });

  it('does not caption an unpublished release or mark an unverified artist verified', () => {
    renderDesktopSurface({
      artist: { ...artist, is_verified: false },
      latestRelease: {
        title: 'Unannounced',
        slug: 'unannounced',
        artworkUrl: 'https://example.com/release.jpg',
        releaseDate: '2099-01-01T00:00:00.000Z',
        releaseType: 'single',
      },
    });

    const caption = within(screen.getByTestId('profile-desktop-caption'));
    expect(caption.getByText(artist.tagline)).toBeVisible();
    expect(caption.queryByText('Unannounced')).toBeNull();
    expect(
      caption.queryByRole('img', { name: 'Verified Jovie Profile' })
    ).toBeNull();
  });

  it('keeps social destinations out of the Music listening actions', () => {
    mockGetCanonicalProfileDSPs.mockReturnValue([
      SPOTIFY_PROFILE_DSP,
      DISCORD_PROFILE_LINK,
    ]);

    renderDesktopSurface({ activeMode: 'listen' });

    expect(screen.getByRole('button', { name: 'Spotify' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Discord' })).toBeNull();
  });

  it.each(['profile', 'listen', 'tour', 'about'] as const)(
    'hides the desktop back control on the %s tab for logged-out visitors',
    activeMode => {
      mockUseIsAuthenticated.mockReturnValue(false);
      renderDesktopSurface({ activeMode, onBack: vi.fn() });
      expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    }
  );

  it('bounds the public-profile Pen capture to the desktop surface (JOV-11623)', () => {
    const { container } = renderDesktopSurface(
      {},
      <section data-testid='below-profile'>Claim this profile</section>
    );
    const sections = container.querySelectorAll(
      '[data-pen-section="public-profile/profile"]'
    );
    expect(sections).toHaveLength(1);
    expect(sections[0]).toBe(
      screen.getByTestId('profile-desktop-surface').parentElement
    );
    expect(sections[0]).toContainElement(
      screen.getByTestId('profile-desktop-content-scroll')
    );
    expect(sections[0]).not.toContainElement(
      screen.getByTestId('below-profile')
    );
  });

  it('shows the desktop back control for a signed-in session', () => {
    mockUseIsAuthenticated.mockReturnValue(true);
    const onBack = vi.fn();
    renderDesktopSurface({ onBack });

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('publishes readiness only after the desktop surface hydrates', () => {
    const surface = (
      <ProfileDesktopSurface
        artist={artist}
        socialLinks={[]}
        contacts={contacts}
        drawerOpen={false}
        drawerView='menu'
        onDrawerOpenChange={vi.fn()}
        onDrawerViewChange={vi.fn()}
        onOpenMenu={vi.fn()}
        onPlayClick={vi.fn()}
        profileHref='/timwhite'
      />
    );
    expect(renderToString(surface)).not.toContain(
      'data-interactive-ready="true"'
    );
    const view = render(surface);
    expect(screen.getByTestId('profile-desktop-surface')).toHaveAttribute(
      'data-interactive-ready',
      'true'
    );
    view.unmount();
    expect(screen.queryByTestId('profile-desktop-surface')).toBeNull();
  });

  it('notifies the layout shell when the desktop surface is ready', () => {
    const onReady = vi.fn();
    renderDesktopSurface({ onReady });
    expect(onReady).toHaveBeenCalledTimes(1);
  });
  it('renders the desktop shell and primary navigation', () => {
    const onModeSelect = vi.fn();
    renderDesktopSurface({
      photoDownloadSizes: [],
      onModeSelect,
      isSubscribed: false,
      contentPrefs,
      onTogglePref: vi.fn(),
      onUnsubscribe: vi.fn(),
      getPrimaryTabHref: tab =>
        tab === 'profile' ? '/timwhite' : `/timwhite?mode=${tab}`,
    });

    expect(screen.getByTestId('profile-desktop-surface')).toBeInTheDocument();
    const navigation = screen.getByRole('navigation', {
      name: 'Profile Navigation',
    });
    expect(navigation).toHaveAttribute(
      'data-public-profile-nav',
      'profile,listen,about'
    );
    expect(
      within(navigation).getByRole('link', { name: 'Home' })
    ).toBeInTheDocument();
    expect(
      within(navigation).getByRole('link', { name: 'Music' })
    ).toHaveAttribute('href', '/timwhite?mode=listen');
    // JOV-14241: hide Events in nav when there are no upcoming dates.
    expect(
      within(navigation).queryByRole('link', { name: 'Events' })
    ).not.toBeInTheDocument();
    expect(
      within(navigation).getByRole('link', { name: 'About' })
    ).toBeInTheDocument();
    expect(
      within(navigation).queryByRole('link', { name: 'Shows' })
    ).not.toBeInTheDocument();
    expect(
      within(navigation).queryByRole('link', { name: 'Alerts' })
    ).not.toBeInTheDocument();
    expect(
      within(navigation).queryByRole('button', { name: 'Get updates' })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('profile-desktop-cover-accent-line')
    ).not.toBeInTheDocument();

    const listenCta = screen.getByRole('button', { name: 'Listen' });
    expect(listenCta).toHaveClass('h-auto', 'min-h-7');
    expect(listenCta).toHaveClass(
      'before:h-full',
      'before:min-h-11',
      'before:min-w-11'
    );
    const profileHeader = screen.getByTestId('profile-header');
    expect(profileHeader).toHaveClass('min-w-0', 'max-w-full');
    expect(profileHeader).toHaveClass('focus-visible:ring-focus');
    expect(within(profileHeader).getByText('Tim White')).toHaveClass(
      'min-w-0',
      'line-clamp-2 wrap-anywhere'
    );
    expect(
      screen.getByText('Producer, songwriter, and after-hours romantic.')
    ).toHaveClass('line-clamp-2');
    expect(screen.getByTestId('mock-desktop-drawer')).toHaveAttribute(
      'data-presentation',
      'modal'
    );
  });

  it('renders DSP actions in desktop listen mode', () => {
    render(
      <ProfileDesktopSurface
        artist={artist}
        socialLinks={[]}
        contacts={contacts}
        photoDownloadSizes={[]}
        latestRelease={{
          title: 'Never Say A Word',
          slug: 'never-say-a-word',
          artworkUrl: 'https://example.com/never-say-a-word.jpg',
          releaseDate: '2026-08-01T00:00:00.000Z',
          releaseType: 'single',
        }}
        profileSettings={{ showOldReleases: true }}
        drawerOpen={false}
        drawerView='menu'
        activeMode='listen'
        onModeSelect={vi.fn()}
        onDrawerOpenChange={vi.fn()}
        onDrawerViewChange={vi.fn()}
        onOpenMenu={vi.fn()}
        onPlayClick={vi.fn()}
        profileHref='/timwhite'
        isSubscribed={false}
        contentPrefs={contentPrefs}
        onTogglePref={vi.fn()}
        onUnsubscribe={vi.fn()}
      />
    );

    expect(screen.getByTestId('mock-static-listen-interface')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Spotify' })).toBeVisible();
    // JOV-9611: desktop-only art is lazy, never an unconditional priority image.
    const listenArtwork = screen.getByAltText('Never Say A Word');
    expect(listenArtwork).toHaveAttribute('data-priority', 'false');
    expect(listenArtwork).toHaveAttribute('loading', 'lazy');

    const listenGrid = screen.getByTestId('profile-listen-desktop-grid');
    expect(listenGrid).toHaveClass(PROFILE_LISTEN_DESKTOP_GRID_CLASSNAME);
    expect(
      screen.getByTestId('profile-primary-tab-artist-streaming')
    ).toHaveClass(PROFILE_LISTEN_RELEASES_COLUMN_CLASSNAME);
    expect(screen.getByTestId('profile-listen-dsp-column')).toHaveClass(
      PROFILE_LISTEN_DSP_COLUMN_CLASSNAME
    );
  });

  it('omits fan-capture actions when fan capture is disabled', () => {
    render(
      <ProfileDesktopSurface
        artist={artist}
        socialLinks={[]}
        contacts={contacts}
        photoDownloadSizes={[]}
        drawerOpen={false}
        drawerView='menu'
        activeMode='subscribe'
        onModeSelect={vi.fn()}
        onDrawerOpenChange={vi.fn()}
        onDrawerViewChange={vi.fn()}
        onOpenMenu={vi.fn()}
        onPlayClick={vi.fn()}
        profileHref='/timwhite'
        allowFanCapture={false}
        isSubscribed={false}
        contentPrefs={contentPrefs}
        onTogglePref={vi.fn()}
        onUnsubscribe={vi.fn()}
      />
    );

    expect(
      screen.queryByRole('button', { name: 'Alerts' })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('mock-desktop-alerts-cta')
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('profile-desktop-home-overview')).toHaveAttribute(
      'data-side-rail-enabled',
      'false'
    );
    expect(screen.getByTestId('profile-desktop-side-rail')).toHaveClass(
      'hidden'
    );
    expect(screen.getByTestId('profile-desktop-main-content')).toHaveClass(
      '[@media(min-width:1180px)]:contents'
    );
    expect(screen.getByTestId('profile-desktop-surface')).toBeInTheDocument();
  });

  it('chains overscroll to the document instead of trapping the wheel (JOV-7412)', () => {
    render(
      <ProfileDesktopSurface
        artist={artist}
        socialLinks={[]}
        contacts={contacts}
        drawerOpen={false}
        drawerView='menu'
        activeMode='profile'
        onDrawerOpenChange={vi.fn()}
        onDrawerViewChange={vi.fn()}
        onOpenMenu={vi.fn()}
        onPlayClick={vi.fn()}
        profileHref='/timwhite'
      />
    );

    const scrollPane = screen.getByTestId('profile-desktop-content-scroll');
    expect(scrollPane).toHaveClass('overflow-y-auto', 'overscroll-auto');
    expect(scrollPane.className).not.toMatch(/\boverscroll-contain\b/);
  });

  // JOV-6453: while the AnonCookieBootstrap fetch is still in flight the
  // variant-dependent hero CTA stays inert so it cannot morph post-paint.
  it('holds the hero subscribe CTA inert while the visitor assignment resolves', () => {
    // No playable destinations -> hero primary action resolves to subscribe.
    mockGetCanonicalProfileDSPs.mockReturnValue([]);
    render(
      <ProfileDesktopSurface
        artist={artist}
        socialLinks={[]}
        contacts={contacts}
        photoDownloadSizes={[]}
        drawerOpen={false}
        drawerView='menu'
        activeMode='profile'
        onModeSelect={vi.fn()}
        onDrawerOpenChange={vi.fn()}
        onDrawerViewChange={vi.fn()}
        onOpenMenu={vi.fn()}
        onPlayClick={vi.fn()}
        profileHref='/timwhite'
        allowFanCapture
        visitorAssignmentResolved={false}
        isSubscribed={false}
        contentPrefs={contentPrefs}
        onTogglePref={vi.fn()}
        onUnsubscribe={vi.fn()}
      />
    );

    const resolving = screen.getByTestId('profile-desktop-subscribe-resolving');
    expect(resolving).toBeDisabled();
    expect(resolving).toHaveAttribute('aria-busy', 'true');
    expect(
      screen.queryByTestId('mock-desktop-alerts-cta')
    ).not.toBeInTheDocument();
  });

  it('mounts the hero subscribe CTA once the visitor assignment is resolved', () => {
    mockGetCanonicalProfileDSPs.mockReturnValue([]);
    render(
      <ProfileDesktopSurface
        artist={artist}
        socialLinks={[]}
        contacts={contacts}
        photoDownloadSizes={[]}
        drawerOpen={false}
        drawerView='menu'
        activeMode='profile'
        onModeSelect={vi.fn()}
        onDrawerOpenChange={vi.fn()}
        onDrawerViewChange={vi.fn()}
        onOpenMenu={vi.fn()}
        onPlayClick={vi.fn()}
        profileHref='/timwhite'
        allowFanCapture
        visitorAssignmentResolved
        isSubscribed={false}
        contentPrefs={contentPrefs}
        onTogglePref={vi.fn()}
        onUnsubscribe={vi.fn()}
      />
    );

    expect(screen.getByTestId('mock-desktop-alerts-cta')).toBeInTheDocument();
    expect(
      screen.queryByTestId('profile-desktop-subscribe-resolving')
    ).not.toBeInTheDocument();
  });

  // Regression: JOV-4103 — desktop hero must render social media icons.
  it('renders hero social icons when Instagram and Twitter links are present', () => {
    render(
      <ProfileDesktopSurface
        artist={artist}
        socialLinks={[
          {
            id: 'ig-1',
            artist_id: artist.id,
            platform: 'instagram',
            url: 'https://instagram.com/timwhite',
            clicks: 0,
            created_at: '2026-01-01T00:00:00.000Z',
          },
          {
            id: 'tw-1',
            artist_id: artist.id,
            platform: 'twitter',
            url: 'https://x.com/timwhite',
            clicks: 0,
            created_at: '2026-01-01T00:00:00.000Z',
          },
        ]}
        contacts={contacts}
        photoDownloadSizes={[]}
        drawerOpen={false}
        drawerView='menu'
        activeMode='profile'
        onModeSelect={vi.fn()}
        onDrawerOpenChange={vi.fn()}
        onDrawerViewChange={vi.fn()}
        onOpenMenu={vi.fn()}
        onPlayClick={vi.fn()}
        profileHref='/timwhite'
        isSubscribed={false}
        contentPrefs={contentPrefs}
        onTogglePref={vi.fn()}
        onUnsubscribe={vi.fn()}
      />
    );

    expect(
      screen.getByRole('link', { name: 'Follow Tim White on Instagram' })
    ).toHaveAttribute('href', 'https://instagram.com/timwhite');
    expect(
      screen.getByRole('link', { name: 'Follow Tim White on Twitter' })
    ).toHaveAttribute('href', 'https://x.com/timwhite');
  });

  describe('Home alerts honesty (JOV-6197)', () => {
    it('shows one Get updates invitation before signup and no preference switches', () => {
      const onModeSelect = vi.fn();
      const onTogglePref = vi.fn();
      render(
        <ProfileDesktopSurface
          artist={artist}
          socialLinks={[]}
          contacts={contacts}
          photoDownloadSizes={[]}
          drawerOpen={false}
          drawerView='menu'
          activeMode='profile'
          onModeSelect={onModeSelect}
          onDrawerOpenChange={vi.fn()}
          onDrawerViewChange={vi.fn()}
          onOpenMenu={vi.fn()}
          onPlayClick={vi.fn()}
          profileHref='/timwhite'
          allowFanCapture
          isSubscribed={false}
          contentPrefs={contentPrefs}
          onTogglePref={onTogglePref}
          onUnsubscribe={vi.fn()}
        />
      );

      expect(screen.getByTestId('profile-desktop-get-updates')).toBeVisible();
      // TRU-06 (prod audit 2026-11-28): no shows, no merch, so promise music.
      expect(screen.getByText('New music.')).toBeVisible();
      expect(screen.getAllByText('Get updates').length).toBeGreaterThan(0);
      expect(
        screen.queryByRole('switch', { name: 'New Music' })
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('switch', { name: 'Events' })
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('switch', { name: 'Merch' })
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'View Events' })
      ).not.toBeInTheDocument();
      // JOV-14241: empty Events card is omitted, not empty-state copy.
      expect(screen.queryByText('Events')).not.toBeInTheDocument();
      expect(
        screen.queryByText('No live shows listed.')
      ).not.toBeInTheDocument();
      expect(screen.queryByText('No upcoming shows.')).not.toBeInTheDocument();

      screen.getByTestId('profile-desktop-get-updates').click();
      expect(onModeSelect).toHaveBeenCalledWith('subscribe');
      expect(onTogglePref).not.toHaveBeenCalled();
    });

    it('keeps preference switches inside Manage after signup', () => {
      const onTogglePref = vi.fn<(key: NotificationContentType) => void>();
      render(
        <ProfileDesktopSurface
          artist={artist}
          socialLinks={[]}
          contacts={contacts}
          photoDownloadSizes={[]}
          drawerOpen={false}
          drawerView='menu'
          activeMode='subscribe'
          onModeSelect={vi.fn()}
          onDrawerOpenChange={vi.fn()}
          onDrawerViewChange={vi.fn()}
          onOpenMenu={vi.fn()}
          onPlayClick={vi.fn()}
          profileHref='/timwhite'
          allowFanCapture
          isSubscribed
          contentPrefs={contentPrefs}
          onTogglePref={onTogglePref}
          onUnsubscribe={vi.fn()}
        />
      );

      expect(
        screen.getByTestId('profile-desktop-manage-settings')
      ).toBeVisible();
      const merchSwitch = screen.getByRole('switch', { name: 'Merch' });
      expect(merchSwitch).toHaveAttribute('aria-checked', 'false');
      merchSwitch.click();
      expect(onTogglePref).toHaveBeenCalledWith('merch');
      expect(screen.getByRole('switch', { name: 'New Music' })).toHaveAttribute(
        'aria-checked',
        'true'
      );
    });
  });
  // Regression: hero social labels must use registry brand casing
  // (tiktok → 'TikTok'), not naive title case ('Tiktok').
  it('renders registry-cased hero social aria labels for TikTok', () => {
    render(
      <ProfileDesktopSurface
        artist={artist}
        socialLinks={[
          {
            id: 'tt-1',
            artist_id: artist.id,
            platform: 'tiktok',
            url: 'https://www.tiktok.com/@timwhite',
            clicks: 0,
            created_at: '2026-01-01T00:00:00.000Z',
          },
        ]}
        contacts={contacts}
        photoDownloadSizes={[]}
        drawerOpen={false}
        drawerView='menu'
        activeMode='profile'
        onModeSelect={vi.fn()}
        onDrawerOpenChange={vi.fn()}
        onDrawerViewChange={vi.fn()}
        onOpenMenu={vi.fn()}
        onPlayClick={vi.fn()}
        profileHref='/timwhite'
        isSubscribed={false}
        contentPrefs={contentPrefs}
        onTogglePref={vi.fn()}
        onUnsubscribe={vi.fn()}
      />
    );

    expect(
      screen.getByRole('link', { name: 'Follow Tim White on TikTok' })
    ).toHaveAttribute('href', 'https://www.tiktok.com/@timwhite');
    expect(
      screen.queryByRole('link', { name: 'Follow Tim White on Tiktok' })
    ).toBeNull();
  });

  it.each(['profile', 'tour'] as const)(
    'uses the venue day in the desktop %s show row',
    activeMode => {
      const upcomingShow = {
        ...upcomingShowFixture,
        startDate: '2030-09-24T03:00:00Z',
        timezone: 'America/Chicago',
      };
      render(
        <ProfileDesktopSurface
          artist={artist}
          socialLinks={[]}
          contacts={contacts}
          photoDownloadSizes={[]}
          tourDates={[upcomingShow]}
          drawerOpen={false}
          drawerView='menu'
          activeMode={activeMode}
          onModeSelect={vi.fn()}
          onDrawerOpenChange={vi.fn()}
          onDrawerViewChange={vi.fn()}
          onOpenMenu={vi.fn()}
          onPlayClick={vi.fn()}
          profileHref='/timwhite'
        />
      );
      expect(screen.getByText('Sep')).toBeVisible();
      expect(screen.getByText('23')).toBeVisible();
      expect(screen.queryByText('24')).toBeNull();
    }
  );

  // JOV-4429: tour lists often reuse one ticketing URL for every date, so
  // each Tickets link needs a unique accessible name (WCAG 2.4.4).
  it.each(['profile', 'tour'] as const)(
    'gives per-event Tickets links unique accessible names in %s mode',
    activeMode => {
      const makeShow = (
        id: string,
        venueName: string,
        startDate: string
      ): TourDateViewModel => ({
        id,
        profileId: artist.id,
        externalId: null,
        provider: 'manual',
        eventType: 'tour',
        confirmationStatus: 'confirmed',
        reviewedAt: '2026-01-01T00:00:00.000Z',
        title: null,
        venueName,
        city: 'Los Angeles',
        region: 'CA',
        country: 'US',
        startDate,
        startTime: null,
        timezone: 'America/Chicago',
        latitude: null,
        longitude: null,
        ticketUrl: 'https://tickets.example.com/tour',
        ticketStatus: 'available',
        lastSyncedAt: null,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      });

      render(
        <ProfileDesktopSurface
          artist={artist}
          socialLinks={[]}
          contacts={contacts}
          photoDownloadSizes={[]}
          tourDates={[
            makeShow('show-1', 'The Echo', '2030-09-24T03:00:00Z'),
            makeShow('show-2', 'The Wiltern', '2030-09-26T03:00:00Z'),
          ]}
          drawerOpen={false}
          drawerView='menu'
          activeMode={activeMode}
          onModeSelect={vi.fn()}
          onDrawerOpenChange={vi.fn()}
          onDrawerViewChange={vi.fn()}
          onOpenMenu={vi.fn()}
          onPlayClick={vi.fn()}
          profileHref='/timwhite'
        />
      );

      expect(
        screen.getByRole('link', { name: 'Tickets for The Echo on Sep 23' })
      ).toHaveAttribute('href', 'https://tickets.example.com/tour');
      expect(
        screen.getByRole('link', { name: 'Tickets for The Wiltern on Sep 25' })
      ).toHaveAttribute('href', 'https://tickets.example.com/tour');
    }
  );

  it('offers View Events only when upcoming dates exist', () => {
    const onModeSelect = vi.fn();
    render(
      <ProfileDesktopSurface
        artist={artist}
        socialLinks={[]}
        contacts={contacts}
        photoDownloadSizes={[]}
        tourDates={[upcomingShowFixture]}
        drawerOpen={false}
        drawerView='menu'
        activeMode='profile'
        onModeSelect={onModeSelect}
        onDrawerOpenChange={vi.fn()}
        onDrawerViewChange={vi.fn()}
        onOpenMenu={vi.fn()}
        onPlayClick={vi.fn()}
        profileHref='/timwhite'
      />
    );

    const navigation = screen.getByRole('navigation', {
      name: 'Profile Navigation',
    });
    expect(navigation).toHaveAttribute(
      'data-public-profile-nav',
      'profile,listen,tour,about'
    );
    fireEvent.click(within(navigation).getByRole('button', { name: 'Events' }));
    expect(onModeSelect).toHaveBeenCalledWith('tour');
    screen.getByRole('button', { name: 'View Events' }).click();
    expect(onModeSelect).toHaveBeenCalledWith('tour');
  });

  it('keeps Home release rows as release-scoped links without decorative controls', () => {
    render(
      <ProfileDesktopSurface
        artist={artist}
        socialLinks={[]}
        contacts={contacts}
        photoDownloadSizes={[]}
        releases={[
          {
            id: 'release-1',
            title: 'Training Season',
            slug: 'training-season',
            releaseType: 'single',
            releaseDate: '2026-04-24',
            artworkUrl: null,
            artistNames: ['Tim White'],
          },
        ]}
        drawerOpen={false}
        drawerView='menu'
        activeMode='profile'
        onModeSelect={vi.fn()}
        onDrawerOpenChange={vi.fn()}
        onDrawerViewChange={vi.fn()}
        onOpenMenu={vi.fn()}
        onPlayClick={vi.fn()}
        profileHref='/timwhite'
      />
    );

    const releaseLink = screen.getByRole('link', { name: /Training Season/ });
    expect(releaseLink).toHaveAttribute('href', '/timwhite/training-season');
    expect(within(releaseLink).queryByRole('button')).not.toBeInTheDocument();
  });

  it('keeps portaled overlays closed while overlays are disabled (JOV-6452)', () => {
    render(
      <ProfileDesktopSurface
        artist={artist}
        socialLinks={[]}
        contacts={contacts}
        photoDownloadSizes={[]}
        drawerOpen
        drawerView='menu'
        activeMode='subscribe'
        onModeSelect={vi.fn()}
        onDrawerOpenChange={vi.fn()}
        onDrawerViewChange={vi.fn()}
        onOpenMenu={vi.fn()}
        onPlayClick={vi.fn()}
        profileHref='/timwhite'
        allowFanCapture
        isSubscribed={false}
        contentPrefs={contentPrefs}
        onTogglePref={vi.fn()}
        onUnsubscribe={vi.fn()}
        overlaysEnabled={false}
      />
    );

    expect(screen.getByTestId('mock-desktop-drawer')).toHaveAttribute(
      'data-open',
      'false'
    );
    expect(
      screen.queryByTestId('mock-desktop-alerts-cta')
    ).not.toBeInTheDocument();
  });

  it('opens portaled overlays once overlays are enabled', () => {
    render(
      <ProfileDesktopSurface
        artist={artist}
        socialLinks={[]}
        contacts={contacts}
        photoDownloadSizes={[]}
        drawerOpen
        drawerView='menu'
        activeMode='subscribe'
        onModeSelect={vi.fn()}
        onDrawerOpenChange={vi.fn()}
        onDrawerViewChange={vi.fn()}
        onOpenMenu={vi.fn()}
        onPlayClick={vi.fn()}
        profileHref='/timwhite'
        allowFanCapture
        isSubscribed={false}
        contentPrefs={contentPrefs}
        onTogglePref={vi.fn()}
        onUnsubscribe={vi.fn()}
      />
    );

    expect(screen.getByTestId('mock-desktop-drawer')).toHaveAttribute(
      'data-open',
      'true'
    );
    expect(screen.getByTestId('mock-desktop-alerts-cta')).toBeInTheDocument();
  });

  it('lists streaming services in the side rail, not as an artist-generic Listen card, beside an imported catalog', () => {
    render(
      <ProfileDesktopSurface
        artist={artist}
        socialLinks={[]}
        contacts={contacts}
        photoDownloadSizes={[]}
        releases={[
          {
            id: 'release-1',
            title: 'Training Season',
            slug: 'training-season',
            releaseType: 'single',
            releaseDate: '2026-04-24',
            artworkUrl: null,
            artistNames: ['Tim White'],
          },
        ]}
        drawerOpen={false}
        drawerView='menu'
        activeMode='listen'
        onModeSelect={vi.fn()}
        onDrawerOpenChange={vi.fn()}
        onDrawerViewChange={vi.fn()}
        onOpenMenu={vi.fn()}
        onPlayClick={vi.fn()}
        profileHref='/timwhite'
      />
    );

    expect(screen.getByTestId('profile-primary-tab-releases')).toBeVisible();
    expect(
      screen.queryByTestId('profile-primary-tab-artist-streaming')
    ).not.toBeInTheDocument();
    // Every provider stays a visible desktop action (A11y/axe DSP admission).
    const services = screen.getByTestId('profile-listen-desktop-services');
    const spotify = within(services).getByRole('button', { name: 'Spotify' });
    expect(spotify).toBeVisible();
  });

  it('routes selected credits into the drawer About destination (JOV-6199)', () => {
    render(
      <ProfileDesktopSurface
        artist={artist}
        socialLinks={[]}
        contacts={contacts}
        drawerOpen={true}
        drawerView='about'
        activeMode='profile'
        onDrawerOpenChange={vi.fn()}
        onDrawerViewChange={vi.fn()}
        onOpenMenu={vi.fn()}
        onPlayClick={vi.fn()}
        profileHref='/timwhite'
        onOpenReleaseCredits={vi.fn()}
        creditSegments={[
          { type: 'text', text: 'Credited on "' },
          {
            type: 'release',
            text: 'Neon Circuit',
            href: '/timwhite/neon-circuit',
          },
          { type: 'text', text: '".' },
        ]}
      />
    );

    expect(screen.getByTestId('mock-desktop-drawer')).toHaveAttribute(
      'data-credit-segments',
      'text|release|text'
    );
    expect(screen.getByTestId('mock-desktop-drawer')).toHaveAttribute(
      'data-release-credits',
      'true'
    );
  });

  it('renders Jovie footer branding in the desktop content scroll (JOV-8777)', () => {
    render(
      <ProfileDesktopSurface
        artist={artist}
        socialLinks={[]}
        contacts={contacts}
        photoDownloadSizes={[]}
        drawerOpen={false}
        drawerView='menu'
        activeMode='profile'
        onDrawerOpenChange={vi.fn()}
        onDrawerViewChange={vi.fn()}
        onOpenMenu={vi.fn()}
        onPlayClick={vi.fn()}
        profileHref='/timwhite'
      />
    );

    const branding = screen.getByTestId('profile-jovie-branding');
    expect(
      within(branding).getByRole('link', { name: /Made with Jovie/i })
    ).toHaveAttribute(
      'href',
      `${getClaimProfileIntent().href}&utm_source=profile&utm_artist=${artist.handle}`
    );
    // Follows the content instead of pinning to the fold, so short tabs
    // like About leave no empty band above it (viewport sweep).
    expect(branding).not.toHaveClass('mt-auto');
  });

  it('omits Jovie footer branding when hideJovieBranding is set (JOV-8777)', () => {
    render(
      <ProfileDesktopSurface
        artist={artist}
        socialLinks={[]}
        contacts={contacts}
        photoDownloadSizes={[]}
        drawerOpen={false}
        drawerView='menu'
        activeMode='profile'
        onDrawerOpenChange={vi.fn()}
        onDrawerViewChange={vi.fn()}
        onOpenMenu={vi.fn()}
        onPlayClick={vi.fn()}
        profileHref='/timwhite'
        hideJovieBranding
      />
    );

    expect(screen.queryByTestId('profile-jovie-branding')).toBeNull();
  });

  it('locks the canonical D9kdx home grid (JOV-11623)', () => {
    const onDrawerViewChange = vi.fn();
    render(
      <ProfileDesktopSurface
        artist={artist}
        socialLinks={[
          {
            id: 'venmo-1',
            platform: 'venmo',
            url: 'https://venmo.com/timwhite',
          } as LegacySocialLink,
        ]}
        contacts={contacts}
        photoDownloadSizes={[]}
        tourDates={[upcomingShowFixture]}
        drawerOpen={false}
        drawerView='menu'
        activeMode='profile'
        onModeSelect={vi.fn()}
        onDrawerOpenChange={vi.fn()}
        onDrawerViewChange={onDrawerViewChange}
        onOpenMenu={vi.fn()}
        onPlayClick={vi.fn()}
        profileHref='/timwhite'
        showPayButton
        releases={[...HOMEPAGE_PROFILE_PREVIEW_DRAWER_RELEASES]}
        latestRelease={HOMEPAGE_PROFILE_PREVIEW_RELEASES.live}
      />
    );

    expect(screen.getByTestId('profile-desktop-surface')).toHaveAttribute(
      'data-mode',
      'profile'
    );
    const overview = screen.getByTestId('profile-desktop-home-overview');
    expect(overview).toHaveClass(
      '[@media(min-width:1180px)]:grid-cols-[minmax(420px,520px)_minmax(0,1fr)_320px]'
    );
    expect(screen.getByTestId('profile-desktop-side-rail')).toHaveClass(
      '[@media(min-width:1180px)]:col-start-3 content-start' // rows not stretched
    );

    const secondary = screen.getByTestId('profile-desktop-secondary-grid');
    expect(secondary).toHaveClass('grid-cols-1', 'min-w-0'); // 1440px overlap
    const selectedWork = within(secondary).getByRole('heading', {
      name: 'Selected work',
    });
    const events = within(secondary).getByText('Events');
    expect(
      selectedWork.compareDocumentPosition(events) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      within(secondary).getByRole('button', { name: 'View all' })
    ).toBeInTheDocument();
    expect(
      within(selectedWork.closest('section')!).getAllByRole('link')
    ).toHaveLength(3);
    expect(screen.getByTestId('profile-desktop-payments-card')).toBeVisible();
    expect(screen.getByText('Send support directly.')).toBeVisible();
    screen.getByTestId('profile-desktop-open-payments').click();
    expect(onDrawerViewChange).toHaveBeenCalledWith('pay');
  });

  it('omits the D9kdx Payments card when no pay destination exists', () => {
    render(
      <ProfileDesktopSurface
        artist={artist}
        socialLinks={[]}
        contacts={contacts}
        photoDownloadSizes={[]}
        drawerOpen={false}
        drawerView='menu'
        activeMode='profile'
        onModeSelect={vi.fn()}
        onDrawerOpenChange={vi.fn()}
        onDrawerViewChange={vi.fn()}
        onOpenMenu={vi.fn()}
        onPlayClick={vi.fn()}
        profileHref='/timwhite'
        showPayButton
      />
    );

    expect(
      screen.queryByTestId('profile-desktop-payments-card')
    ).not.toBeInTheDocument();
  });
});
