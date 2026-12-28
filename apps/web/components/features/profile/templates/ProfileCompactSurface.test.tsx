import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import type { DynamicOptions } from 'next/dist/shared/lib/app-dynamic';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getClaimProfileIntent } from '@/data/marketingCtaIntents';
import {
  COMPACT_PROFILE_ARTIST as artist,
  DISCORD_PROFILE_LINK,
  SPOTIFY_PROFILE_DSP,
  TIKTOK_PROFILE_LINK as tiktokLink,
} from '@/tests/fixtures/profile-destinations';
import { mockReleases } from '@/tests/unit/profile/fixtures/profile-compact-template';
import { ProfileCompactSurface } from './ProfileCompactSurface';
import { WebsiteLinksContext } from './ProfileWebsiteLinks';
import { PublicProfileLayoutShell } from './PublicProfileLayoutShell';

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
const lazyOverlays = vi.hoisted(() => ({
  pending: new Map<
    string,
    {
      promise: Promise<{ default: React.ComponentType }>;
      resolve: (value: { default: React.ComponentType }) => void;
    }
  >(),
}));

// App Router lazy/Suspense stays real; only module arrival is controlled.
vi.mock('next/dynamic', async () => {
  const { default: appDynamic } = await vi.importActual<
    typeof import('next/dist/shared/lib/app-dynamic')
  >('next/dist/shared/lib/app-dynamic');
  return {
    default: (loader: () => Promise<unknown>, options?: DynamicOptions) => {
      const kind = String(loader).includes('ProfileUnifiedDrawer')
        ? 'drawer'
        : 'notifications';
      return appDynamic(
        () =>
          lazyOverlays.pending.get(kind)?.promise ??
          Promise.resolve({ default: () => null }),
        options
      );
    },
  };
});

vi.mock('@/components/atoms/ImageWithFallback', () => ({
  ImageWithFallback: ({
    alt,
    src,
    fill: _fill,
    priority: _priority,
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
  }) => React.createElement('img', { alt, src: src ?? undefined, ...props }),
}));

vi.mock('@/components/atoms/SocialIcon', () => ({
  SocialIcon: (props: Record<string, unknown>) =>
    React.createElement('svg', props),
}));

vi.mock('@/features/profile/artist-contacts-button/useArtistContacts', () => ({
  useArtistContacts: () => ({
    available: [],
    primaryChannel: null,
    isEnabled: false,
  }),
}));

vi.mock(
  '@/features/profile/artist-notifications-cta/ProfileInlineNotificationsCTA',
  () => ({
    ProfileInlineNotificationsCTA: () => null,
  })
);

vi.mock('@/features/profile/ProfileHomeRail', () => ({
  ProfileHomeRail: (props: {
    readonly featuredAccent?: { accent: string; strength: string };
    readonly renderTrailing?: (slug: string | null) => React.ReactNode;
  }) => (
    <div
      data-testid='mock-profile-home-rail'
      data-featured-accent={props.featuredAccent?.accent}
      data-featured-strength={props.featuredAccent?.strength}
    >
      {props.renderTrailing?.(null)}
    </div>
  ),
}));

vi.mock('@/features/profile/ProfilePrimaryTabPanel', () => ({
  ProfilePrimaryTabPanel: ({
    mode,
    dsps,
    catalogLoadFailed,
    visitorAssignmentResolved,
    creditSegments,
    contacts,
    modeCardAccents,
  }: {
    readonly mode: string;
    readonly dsps?: readonly { readonly key: string }[];
    readonly catalogLoadFailed?: boolean;
    readonly visitorAssignmentResolved?: boolean;
    readonly creditSegments?: readonly { readonly type: string }[];
    readonly contacts?: readonly { readonly id: string }[];
    readonly modeCardAccents?: Record<string, { accent: string }>;
  }) => (
    <div
      data-testid={`mock-primary-tab-panel-${mode}`}
      data-dsps={(dsps ?? []).map(dsp => dsp.key).join('|')}
      data-catalog-load-failed={catalogLoadFailed ? 'true' : 'false'}
      data-visitor-assignment-resolved={
        visitorAssignmentResolved === false ? 'false' : 'true'
      }
      data-credit-segments={(creditSegments ?? [])
        .map(segment => segment.type)
        .join('|')}
      data-contacts={(contacts ?? []).map(contact => contact.id).join('|')}
      data-accents={
        modeCardAccents
          ? ['listen', 'events', 'payments', 'stay-close']
              .map(kind => modeCardAccents[kind]?.accent)
              .join(',')
          : undefined
      }
    />
  ),
}));

vi.mock('@/features/profile/nav/BottomTabBar', () => ({
  BottomTabBar: () => (
    <div data-testid='profile-tab-bar'>
      <nav data-testid='profile-bottom-nav' aria-label='Profile Navigation' />
    </div>
  ),
}));

vi.mock('@/lib/analytics', () => ({
  track: vi.fn(),
}));

vi.mock('@/lib/dsp', () => ({
  sortDSPsByGeoPopularity: (value: unknown) => value,
}));

const mockCanonicalProfileDSPs = vi.hoisted(() => vi.fn());
vi.mock('@/lib/profile-dsps', () => ({
  getCanonicalProfileDSPs: mockCanonicalProfileDSPs,
}));

const mockUseIsAuthenticated = vi.hoisted(() => vi.fn(() => false));

vi.mock('@/hooks/useIsAuthenticated', () => ({
  useIsAuthenticated: () => mockUseIsAuthenticated(),
}));
function renderSurface(
  overrides: Partial<React.ComponentProps<typeof ProfileCompactSurface>> = {}
) {
  return render(
    <ProfileCompactSurface
      artist={artist}
      socialLinks={[]}
      contacts={[]}
      drawerOpen={false}
      drawerView='menu'
      activeMode='profile'
      onDrawerOpenChange={vi.fn()}
      onDrawerViewChange={vi.fn()}
      onBack={vi.fn()}
      onOpenMenu={vi.fn()}
      onPlayClick={vi.fn()}
      onShare={vi.fn()}
      profileHref='/timwhite'
      renderInteractiveOverlays={false}
      releases={mockReleases}
      {...overrides}
    />
  );
}

describe('ProfileCompactSurface', () => {
  beforeEach(() => {
    mockUseIsAuthenticated.mockReturnValue(false);
    mockCanonicalProfileDSPs.mockReturnValue([]);
  });

  it.each(['notifications'])(
    'keeps the mounted profile and focused claim available while the %s module loads',
    async kind => {
      let releaseModule!: (value: { default: React.ComponentType }) => void;
      const promise = new Promise<{ default: React.ComponentType }>(resolve => {
        releaseModule = resolve;
      });
      lazyOverlays.pending.set(kind, { promise, resolve: releaseModule });
      const Overlay = () => <button type='button'>{kind} ready</button>;
      const profile = (ready: boolean) => (
        <React.Suspense fallback={<div role='status'>Loading profile</div>}>
          <PublicProfileLayoutShell
            artistName={artist.name}
            heroImageUrl={null}
            heroImageError={false}
            isDesktopLayout={false}
            shouldRenderHeading={false}
            compactSurface={
              <ProfileCompactSurface
                artist={artist}
                socialLinks={[]}
                contacts={[]}
                drawerOpen={false}
                drawerView='menu'
                activeMode='profile'
                onDrawerOpenChange={vi.fn()}
                onDrawerViewChange={vi.fn()}
                onBack={vi.fn()}
                onOpenMenu={vi.fn()}
                onPlayClick={vi.fn()}
                onShare={vi.fn()}
                profileHref='/timwhite'
                proofClaimCta={{ href: '/start', label: 'Claim yours' }}
                renderInteractiveOverlays={kind === 'drawer' ? ready : true}
                visitorAssignmentResolved={
                  kind === 'notifications' ? ready : false
                }
              />
            }
          />
        </React.Suspense>
      );
      const view = render(profile(false));
      // The already-present closed drawer may resolve before the per-visitor
      // assignment enables the separate notifications module.
      await act(async () => {});
      const heading = screen.getByRole('heading', { name: artist.name });
      const claim = screen.getByRole('link', { name: /Claim yours/ });
      const dock = screen.getByTestId('profile-tab-bar');
      claim.focus();
      expect(claim).toHaveFocus();
      view.rerender(profile(true));
      try {
        expect(heading).toBeVisible();
        expect(claim).toBeVisible();
        expect(dock).toBeVisible();
        expect(claim).toHaveFocus();
        expect(screen.queryByRole('status')).not.toBeInTheDocument();
      } finally {
        await act(async () => releaseModule({ default: Overlay }));
        lazyOverlays.pending.delete(kind);
      }
      expect(
        screen.getByRole('button', { name: `${kind} ready` })
      ).toBeVisible();
      expect(screen.getByRole('heading', { name: artist.name })).toBe(heading);
      expect(screen.getByRole('link', { name: /Claim yours/ })).toBe(claim);
      expect(claim).toHaveFocus();
    }
  );

  it('places a ticket link inside the phone scroll region', () => {
    render(
      <WebsiteLinksContext
        value={[
          { id: 'tickets', title: 'Billets', href: '/out/w_qrstuvwxyz012345' },
        ]}
      >
        <ProfileCompactSurface
          artist={{ ...artist, name: 'Lune aux Pins', handle: 'luneauxpins' }}
          socialLinks={[]}
          contacts={[]}
          drawerOpen={false}
          drawerView='menu'
          activeMode='profile'
          onDrawerOpenChange={vi.fn()}
          onDrawerViewChange={vi.fn()}
          onBack={vi.fn()}
          onOpenMenu={vi.fn()}
          onPlayClick={vi.fn()}
          onShare={vi.fn()}
          profileHref='/luneauxpins'
          renderInteractiveOverlays={false}
          releases={[]}
        />
      </WebsiteLinksContext>
    );
    expect(
      within(screen.getByTestId('profile-content-scroll')).getByRole('link', {
        name: 'Billets',
      })
    ).toHaveAttribute('href', '/out/w_qrstuvwxyz012345');
  });

  it('renders the tab strip on the interactive profile', () => {
    renderSurface();

    expect(screen.getByTestId('profile-bottom-nav')).toBeTruthy();
  });

  it.each(['Claim yours', 'Get yours', 'Request access'])(
    'keeps the phone claim bar label and name aligned for %s (JOV-10711)',
    label => {
      renderSurface({ proofClaimCta: { href: '/start', label } });

      const bar = screen.getByTestId('profile-proof-claim-bar');
      const cta = screen.getByTestId('profile-proof-claim-bar-cta');
      expect(cta).toHaveAttribute('href', '/start');
      expect(cta).toHaveClass(
        'h-11',
        'text-on-media/62',
        'hover:text-on-media'
      );
      // WCAG 2.5.3 label-content-name-mismatch: name starts with jov.ie/you.
      expect(cta.getAttribute('aria-label')).toBe(`jov.ie/you ${label}`);
      expect(cta.textContent).toBe(`jov.ie/you ${label}`);
      // JOV-17925: one quiet credit line at the foot of the page, no dock.
      const scroll = screen.getByTestId('profile-content-scroll');
      expect(bar.parentElement).toBe(scroll);
      expect(bar.nextElementSibling).toBeNull();
      expect(screen.queryByTestId('profile-jovie-branding')).toBeNull();
      expect(screen.getByTestId('profile-tab-bar').contains(bar)).toBe(false);
    }
  );

  it('puts a 44pt share control in the header next to the menu', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: share,
    });
    renderSurface();

    const button = screen.getByTestId('profile-header-share');
    expect(button).toHaveAccessibleName(/^Share .+'s profile$/);
    expect(button).toHaveClass('h-11', 'w-11');
    fireEvent.click(button);
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    expect(share.mock.calls[0][0].url).toMatch(/\/[^/]+$/);

    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: undefined,
    });
  });

  it('omits the claim bar on regular profiles', () => {
    renderSurface();

    expect(screen.queryByTestId('profile-proof-claim-bar')).toBeNull();
  });

  it('renders Jovie footer branding on the free public profile (JOV-8777)', () => {
    renderSurface();

    const branding = screen.getByTestId('profile-jovie-branding');
    const link = within(branding).getByRole('link', {
      name: /Powered by Jovie/i,
    });
    expect(link).toHaveAttribute(
      'href',
      `${getClaimProfileIntent().href}&utm_source=profile&utm_artist=${artist.handle}`
    );
  });

  it('omits Jovie footer branding when hideJovieBranding is set (JOV-8777)', () => {
    renderSurface({ hideJovieBranding: true });

    expect(screen.queryByTestId('profile-jovie-branding')).toBeNull();
  });

  it.each(['interactive', 'preview'] as const)(
    'keeps the embedded %s header and shows the dock only for interactive profiles',
    renderMode => {
      renderSurface({ renderMode, presentation: 'embedded' });
      const surface = screen.getByTestId('profile-compact-surface');
      expect(surface).toHaveAttribute('data-presentation', 'embedded');
      expect(surface).toHaveAttribute('data-render-mode', renderMode);
      expect(screen.getByTestId('profile-identity-header')).not.toHaveClass(
        'profile-phone-identity'
      );
      expect(screen.queryByTestId('profile-compact-artist')).toBeNull();
      const dock = screen.queryByTestId('profile-bottom-nav');
      expect(Boolean(dock)).toBe(renderMode === 'interactive');
    }
  );

  it('uses pearlQuiet top chrome without IconButton restyle classes', () => {
    mockUseIsAuthenticated.mockReturnValue(true);
    renderSurface({ allowSignedInEscape: true });

    const back = screen.getByRole('button', { name: 'Back' });
    const menu = screen.getByRole('button', { name: 'Menu' });

    expect(back).not.toHaveClass('profile-top-chrome-icon');
    expect(menu).not.toHaveClass('profile-top-chrome-icon');
    expect(back).toHaveClass('bg-transparent', 'text-primary-token/78');
    expect(menu).toHaveClass('bg-transparent', 'text-primary-token/78');
    expect(menu).toHaveAttribute('aria-haspopup', 'dialog');
  });

  it('shows the back control on the public profile root for a signed-in session', () => {
    mockUseIsAuthenticated.mockReturnValue(true);
    const onBack = vi.fn();

    renderSurface({ onBack, allowSignedInEscape: true });

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it.each(['profile', 'listen', 'tour', 'about'] as const)(
    'hides the back control on the %s tab first landing for logged-out visitors',
    activeMode => {
      renderSurface({ activeMode });
      expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    }
  );

  it('keeps the signed-in back control subject to hideBackButton', () => {
    mockUseIsAuthenticated.mockReturnValue(true);

    renderSurface({ hideBackButton: true, allowSignedInEscape: true });

    expect(
      screen.queryByRole('button', { name: 'Back' })
    ).not.toBeInTheDocument();
  });

  it('does not treat embedded marketing previews as signed-in live profiles', () => {
    mockUseIsAuthenticated.mockReturnValue(true);

    renderSurface({ presentation: 'embedded' });

    expect(
      screen.queryByRole('button', { name: 'Back' })
    ).not.toBeInTheDocument();
  });
  it('keeps social links out of the Music listening destinations', () => {
    mockCanonicalProfileDSPs.mockReturnValue([
      SPOTIFY_PROFILE_DSP,
      DISCORD_PROFILE_LINK,
    ]);
    renderSurface({ activeMode: 'listen' });

    expect(screen.getByTestId('mock-primary-tab-panel-listen')).toHaveAttribute(
      'data-dsps',
      'spotify'
    );
  });

  it('forwards catalog load failure into the Music panel instead of an empty catalog', () => {
    renderSurface({
      activeMode: 'listen',
      catalogLoadFailed: true,
      releases: [],
    });

    expect(screen.getByTestId('mock-primary-tab-panel-listen')).toHaveAttribute(
      'data-catalog-load-failed',
      'true'
    );
  });

  // JOV-6453: subscribe CTA stays a skeleton until per-user
  // experiment assignment resolves, so the flag is forwarded verbatim.
  it('forwards an unresolved visitor assignment into the subscribe panel', () => {
    renderSurface({
      activeMode: 'subscribe',
      visitorAssignmentResolved: false,
    });

    expect(
      screen.getByTestId('mock-primary-tab-panel-subscribe')
    ).toHaveAttribute('data-visitor-assignment-resolved', 'false');
  });

  it('defaults to a resolved visitor assignment for surfaces without bootstrap', () => {
    renderSurface({ activeMode: 'subscribe' });

    expect(
      screen.getByTestId('mock-primary-tab-panel-subscribe')
    ).toHaveAttribute('data-visitor-assignment-resolved', 'true');
  });

  it('routes selected credits into the About panel (JOV-6199)', () => {
    renderSurface({
      activeMode: 'about',
      creditSegments: [
        { type: 'text', text: 'Credited on "' },
        {
          type: 'release',
          text: 'Neon Circuit',
          href: '/timwhite/neon-circuit',
        },
        { type: 'text', text: '".' },
      ],
    });

    const panel = screen.getByTestId('mock-primary-tab-panel-about');
    expect(panel).toHaveAttribute('data-credit-segments', 'text|release|text');
  });

  it('renders registry-cased hero social aria labels for TikTok', () => {
    renderSurface({ socialLinks: [tiktokLink] });

    // Scoped via role+name: the hero social row is the only place rendering
    // this aria label, so screen-level queries are unambiguous here.
    expect(
      screen.getByRole('link', { name: 'Follow Tim White on TikTok' })
    ).toHaveAttribute('href', 'https://www.tiktok.com/@timwhite');
    expect(
      screen.queryByRole('link', { name: 'Follow Tim White on Tiktok' })
    ).toBeNull();
  });

  // JOV-6198/JOV-7123: fan-capture gates the Get Updates action on the
  // identity header — there is no separate alerts card on the home surface.
  it('hides the home Get Updates action when fan capture is disabled', () => {
    renderSurface({ allowFanCapture: false });

    expect(
      screen.queryByTestId('profile-identity-get-updates')
    ).not.toBeInTheDocument();
  });

  it('shows the home Get Updates action when fan capture is enabled', () => {
    renderSurface({ allowFanCapture: true });

    expect(
      screen.getByTestId('profile-identity-get-updates')
    ).toBeInTheDocument();
  });

  it('leads the identity header with Get Updates and opens the subscribe flow', () => {
    const onModeSelect = vi.fn();
    renderSurface({
      allowFanCapture: true,
      renderMode: 'interactive',
      onModeSelect,
    });

    const identity = screen.getByTestId('profile-identity-header');
    expect(
      within(identity).queryByTestId('profile-identity-listen')
    ).toBeNull();
    fireEvent.click(
      within(identity).getByRole('button', { name: 'Get Updates' })
    );
    expect(onModeSelect).toHaveBeenCalledWith('subscribe');
  });

  it('reads Updates On for a subscribed viewer', () => {
    renderSurface({ allowFanCapture: true, isSubscribed: true });

    expect(screen.getByRole('button', { name: 'Updates On' })).toHaveAttribute(
      'data-subscribed',
      'true'
    );
  });

  it('marks only the active public home surface for mobile overflow scoping', () => {
    const { unmount } = renderSurface();
    const homeSurface = screen.getByTestId('profile-compact-surface');

    expect(homeSurface.parentElement).toHaveAttribute(
      'data-profile-home-mode',
      'true'
    );
    expect(homeSurface).not.toHaveAttribute('data-profile-overflow-mode');

    unmount();
    renderSurface({ activeMode: 'listen' });
    const listenSurface = screen.getByTestId('profile-compact-surface');

    expect(listenSurface.parentElement).not.toHaveAttribute(
      'data-profile-home-mode'
    );
    expect(listenSurface).not.toHaveAttribute('data-profile-overflow-mode');
  });

  it('bleeds the Music scrollport to the shell edge and locks horizontal panning', () => {
    renderSurface({ activeMode: 'listen' });

    const scrollRegion = screen.getByTestId('profile-content-scroll');
    expect(scrollRegion.className).toContain('-mx-(--page-pad)');
    expect(scrollRegion.className).toContain('px-(--page-pad)');
    expect(scrollRegion.className).toContain('overflow-x-clip');
    expect(scrollRegion.className).toContain('touch-pan-y');
    expect(scrollRegion.className).toContain('overflow-y-auto');
  });

  it('keeps the chrome, identity header, and content regions in the responsive layout contract', () => {
    renderSurface();

    expect(screen.getByTestId('profile-cover')).toHaveClass(
      'pointer-events-none',
      'absolute',
      'inset-x-0',
      'top-0'
    );
    const scroll = screen.getByTestId('profile-content-scroll');
    expect(
      within(scroll).getByTestId('profile-identity-header')
    ).toBeInTheDocument();
    expect(screen.getByTestId('profile-content-scroll')).toHaveClass(
      'profile-home-content-scroll',
      'min-h-0',
      'flex-1',
      'flex',
      'flex-col',
      'overflow-y-auto',
      'overscroll-contain',
      // JOV-7412: md+ the document scrolls, so the pane must chain overscroll
      // to the page instead of trapping the wheel at its own edges.
      'md:overscroll-auto'
    );
  });

  it('falls home when Events is empty (JOV-14241)', () => {
    const { container } = renderSurface({ activeMode: 'tour', tourDates: [] });
    const homeMode = container.querySelector('[data-mode]');
    expect(homeMode).toHaveAttribute('data-mode', 'profile');
    expect(container.querySelector('[data-mode=tour]')).toBeNull();
  });

  it('puts the tab strip in the page under the identity header on every compact mode (JOV-17936)', () => {
    const modes = ['profile', 'listen', 'about', 'subscribe'] as const;

    for (const activeMode of modes) {
      const view = renderSurface({ activeMode });
      const surface = screen.getByTestId('profile-compact-surface');
      const scroll = screen.getByTestId('profile-content-scroll');
      const column = scroll.parentElement;
      const tabBar = screen.getByTestId('profile-tab-bar');

      if (!(column instanceof HTMLElement)) {
        throw new Error('content scroll has no column parent');
      }

      expect(surface).toHaveAttribute('data-presentation', 'standalone');
      expect(column.parentElement).toBe(surface);
      expect(column).toHaveClass('profile-content-column');
      expect(tabBar.parentElement).toBe(scroll);
      expect(tabBar.previousElementSibling).toHaveAttribute(
        'data-testid',
        'profile-identity-header'
      );
      expect(scroll).toHaveClass('profile-content-scroll-region');
      expect(scroll.className).not.toContain('mask-');
      if (activeMode === 'profile') {
        expect(column).toHaveClass('profile-home-content-column');
      } else {
        expect(column).not.toHaveClass('profile-home-content-column');
      }

      view.unmount();
    }
  });

  it('keeps the content column when an embedded preview renders no dock', () => {
    renderSurface({
      activeMode: 'listen',
      renderMode: 'preview',
      presentation: 'embedded',
    });

    const surface = screen.getByTestId('profile-compact-surface');
    const column = screen.getByTestId('profile-content-scroll').parentElement;

    if (!(column instanceof HTMLElement)) {
      throw new Error('content scroll has no column parent');
    }

    expect(surface).toHaveAttribute('data-presentation', 'embedded');
    expect(column).toHaveClass('profile-content-column');
    expect(column).not.toHaveClass('profile-home-content-column');
    expect(screen.queryByTestId('profile-tab-bar')).toBeNull();
  });

  it('anchors the mode-card accents on the featured artwork, matching the Pen', () => {
    renderSurface({
      latestRelease: {
        title: 'Never Say A Word',
        slug: 'never-say-a-word',
        artworkUrl: '/art.jpg',
        releaseDate: '2026-08-01T00:00:00.000Z',
        releaseType: 'single',
      },
    });

    const rail = screen.getByTestId('mock-profile-home-rail');
    expect(rail).toHaveAttribute('data-featured-accent', 'pulse');
    expect(rail).toHaveAttribute('data-featured-strength', 'art');
  });

  it('uses fixed brand hues and mounts the About panel without a payments card', () => {
    // JOV-7810: the pay surface lives on the pay intent URL, not the About tab.
    renderSurface({
      activeMode: 'about',
      socialLinks: [
        {
          id: 'venmo-1',
          artist_id: artist.id,
          platform: 'venmo',
          url: 'https://venmo.com/u/timwhite',
          clicks: 0,
          created_at: '2026-01-01T00:00:00.000Z',
        },
      ],
    });

    const panel = screen.getByTestId('mock-primary-tab-panel-about');
    // No release art and no photo: each card keeps its fixed brand hue.
    expect(panel).toHaveAttribute('data-accents', 'pulse,ion,ion,ultra');
    expect(screen.queryByTestId('profile-payments-card')).toBeNull();
  });
});
