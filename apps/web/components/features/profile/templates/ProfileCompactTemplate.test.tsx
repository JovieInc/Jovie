import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as shell from '@/components/organisms/profile-shell/useProfileShell';
import { BASE_URL } from '@/constants/domains';
import type { PublicRelease } from '@/features/profile/releases/types';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { PROFILE_STORY_ARTIST } from '../profile-story-fixture';
import { PUBLIC_MUSIC_ERROR_HEADING } from '../profile-surface-state';
import { ProfileCompactTemplate } from './ProfileCompactTemplate';

// State and axe coverage on the real compact surface. The wiring contract
// (drawers, history, flags) lives in tests/unit/profile/profile-compact-template.test.tsx.
// A phone-width sheet hides the desktop shell the way design-system.css does
// below 1180px, so axe audits the page a visitor sees.
let phoneSheet: HTMLStyleElement | null = null;

const RELEASE: PublicRelease = {
  id: 'release-1',
  title: 'Never Say A Word',
  slug: 'never-say-a-word',
  releaseType: 'single',
  releaseDate: '2026-08-01',
  artworkUrl: '/images/avatars/tim-white.jpg',
  artistNames: ['Tim White'],
};

type TemplateProps = ComponentProps<typeof ProfileCompactTemplate>;

function renderTemplate(props: Partial<TemplateProps> = {}, dir?: 'rtl') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <div dir={dir}>
        <ProfileCompactTemplate
          mode='profile'
          artist={PROFILE_STORY_ARTIST}
          socialLinks={[]}
          contacts={[]}
          releases={[RELEASE]}
          {...props}
        />
      </div>
    </QueryClientProvider>
  );
}

function stubAssignmentFetch(impl: () => Promise<Response>) {
  const fetchMock = vi.fn(impl);
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('ProfileCompactTemplate states', () => {
  beforeEach(() => {
    stubAssignmentFetch(async () => {
      throw new TypeError('Failed to fetch');
    });
    phoneSheet = document.createElement('style');
    phoneSheet.textContent =
      '.public-profile-layout-desktop-shell { display: none; }';
    document.head.append(phoneSheet);
  });

  afterEach(() => {
    phoneSheet?.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('renders only checked addresses for a new artist outside the US', () => {
    const link = {
      id: 'tickets',
      platform: 'website',
      artist_id: 'page-2',
      displayText: 'Billets',
      url: `${BASE_URL}/out/w_qrstuvwxyz012345`,
      clicks: 0,
      created_at: '2026-12-20',
    };
    renderTemplate({
      artist: {
        ...PROFILE_STORY_ARTIST,
        id: 'page-2',
        name: 'Lune aux Pins',
        handle: 'luneauxpins',
        location: 'Montréal',
        image_url: undefined,
      },
      viewerCountryCode: 'CA',
      releases: [],
      socialLinks: [
        link,
        {
          ...link,
          id: 'unsafe',
          displayText: 'Private',
          url: 'https://shop.example',
        },
      ],
    });
    expect(screen.getByRole('link', { name: 'Billets' })).toHaveAttribute(
      'href',
      '/out/w_qrstuvwxyz012345'
    );
    expect(screen.queryByText('Private')).toBeNull();
  });

  it('offers one confirmation action across both layouts without navigating away', async () => {
    const user = userEvent.setup();
    const post = stubAssignmentFetch(async () => {
      throw new TypeError('Offline');
    });
    const attempts = () =>
      post.mock.calls.filter(
        ([url]: unknown[]) => url === '/api/notifications/confirm'
      );
    window.history.replaceState({}, '', '/lunarfern#confirm-updates=fixture');
    renderTemplate({
      artist: {
        ...PROFILE_STORY_ARTIST,
        handle: 'lunarfern',
        name: 'Lunar Fern',
      },
      showSubscriptionConfirmedBanner: true,
    });
    const action = await screen.findByRole('button', {
      name: 'Turn On Alerts',
    });
    expect(attempts()).toHaveLength(0);
    expect(window.location.hash).toBe('');
    await user.click(action);
    expect(
      await screen.findByRole('button', { name: 'Turn On Alerts' })
    ).toBeVisible();
    expect(attempts()).toHaveLength(1);
    expect(window.location.pathname).toBe('/lunarfern');
    await user.click(screen.getByRole('button', { name: 'Dismiss' }));
    window.history.replaceState({}, '', '/');
  });

  it.each([false, true])(
    'honors the server SMS decision on a Pro profile: %s',
    smsEnabled => {
      const hook = vi.spyOn(shell, 'useProfileShell');
      renderTemplate({ enableDynamicEngagement: true, smsEnabled });
      expect(hook).toHaveBeenCalledWith(
        expect.objectContaining({ smsEnabled })
      );
    }
  );

  it('labels an embedded preview unless asked for a bare picture', async () => {
    const { unmount } = renderTemplate({ embeddedPreview: true });
    expect(
      await screen.findByTestId('profile-preview-label')
    ).toBeInTheDocument();
    unmount();
    renderTemplate({ embeddedPreview: true, showPreviewLabel: false });
    expect(screen.queryByTestId('profile-preview-label')).toBeNull();
    const surface = screen.getByTestId('profile-compact-surface');
    expect(surface).toHaveAttribute('data-presentation', 'embedded');
    expect(surface).not.toHaveAttribute('data-public-phone');
  });

  it('never writes its profile URL into the page an embedded preview sits in', async () => {
    const push = vi.spyOn(globalThis.history, 'pushState');
    const replace = vi.spyOn(globalThis.history, 'replaceState');
    renderTemplate({ embeddedPreview: true, showPreviewLabel: false });
    await screen.findAllByText(PROFILE_STORY_ARTIST.name);
    const wrote = [...push.mock.calls, ...replace.mock.calls].some(call =>
      String(call[2] ?? '').includes(PROFILE_STORY_ARTIST.handle)
    );
    expect(wrote).toBe(false);
    push.mockRestore();
    replace.mockRestore();
  });

  it('keeps the host URL when a preview uses the responsive profile layout', async () => {
    const href = globalThis.location.href;
    renderTemplate({ historyOwner: 'host' });
    await screen.findAllByText(PROFILE_STORY_ARTIST.name);
    expect(screen.queryByTestId('profile-preview-label')).toBeNull();
    expect(globalThis.location.href).toBe(href);
  });

  it('shares the profile from the surface', async () => {
    const user = userEvent.setup();
    const share = vi.fn(async () => {});
    Object.defineProperty(navigator, 'share', {
      value: share,
      configurable: true,
    });
    const { container } = renderTemplate();

    const chrome = within(screen.getByTestId('profile-top-chrome'));
    for (const control of [
      chrome.getByRole('button', { name: 'Menu' }),
      chrome.getByRole('button', { name: "Share Tim White's profile" }),
    ]) {
      expect(control).toHaveClass(
        'bg-transparent',
        'border-transparent',
        'shadow-none'
      );
    }
    await user.click(
      await screen.findByRole('button', { name: "Share Tim White's profile" })
    );
    await waitFor(() => expect(share).toHaveBeenCalled());
    await expectNoA11yViolations(container);
    Reflect.deleteProperty(navigator, 'share');
  });

  it('holds the alert form as a skeleton until the visitor assignment settles', async () => {
    stubAssignmentFetch(() => new Promise<Response>(() => {}));
    const { container } = renderTemplate({ mode: 'subscribe' });

    const surface = await screen.findByTestId('profile-compact-surface');
    expect(
      within(surface).getByText('Loading subscription form')
    ).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('falls back to the default alert form when the assignment request fails offline', async () => {
    const { container } = renderTemplate({ mode: 'subscribe' });

    const surface = await screen.findByTestId('profile-compact-surface');
    await waitFor(() =>
      expect(
        within(surface).queryByText('Loading subscription form')
      ).toBeNull()
    );
    await expectNoA11yViolations(container);
  });

  it('names the failed catalog instead of an empty one', async () => {
    const { container } = renderTemplate({
      mode: 'releases',
      releases: [],
      catalogLoadFailed: true,
    });

    const surface = await screen.findByTestId('profile-compact-surface');
    expect(
      within(surface).getByRole('heading', { name: PUBLIC_MUSIC_ERROR_HEADING })
    ).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('renders a new profile with no photo, tagline, links or releases', async () => {
    const { container } = renderTemplate({
      artist: {
        ...PROFILE_STORY_ARTIST,
        image_url: undefined,
        tagline: undefined,
        location: null,
        settings: {},
      },
      releases: [],
      latestRelease: null,
    });

    const surface = await screen.findByTestId('profile-compact-surface');
    expect(surface).toBeInTheDocument();
    expect(screen.queryByText('Never Say A Word')).toBeNull();
    expect(within(surface).queryByTestId('profile-featured-shelf')).toBeNull();
    expect(within(surface).queryByRole('button', { name: 'Home' })).toBeNull();
    expect(within(surface).queryByRole('button', { name: 'Music' })).toBeNull();
    await expectNoA11yViolations(container);
  });

  it('handles a long name and a long catalog', async () => {
    const name = 'Tim White and the Los Angeles After Hours Orchestra';
    const { container } = renderTemplate({
      artist: { ...PROFILE_STORY_ARTIST, name },
      releases: Array.from({ length: 8 }, (_, index) => ({
        ...RELEASE,
        id: `release-${index + 1}`,
        slug: `never-say-a-word-part-${index + 1}`,
        title: `Never Say A Word (Extended Club Mix) Part ${index + 1}`,
      })),
    });

    expect(
      await screen.findByRole('button', { name: `Share ${name}'s profile` })
    ).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('has no axe violations right to left', async () => {
    const { container } = renderTemplate(
      {
        artist: {
          ...PROFILE_STORY_ARTIST,
          name: 'تيم وايت',
          tagline: 'منتج وكاتب أغانٍ ورومانسي في ساعات الليل المتأخرة.',
        },
      },
      'rtl'
    );

    expect(
      await screen.findByTestId('profile-compact-surface')
    ).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('keeps the public source marker in desktop navigation hrefs', async () => {
    window.history.replaceState(null, '', '/timwhite?source=qr');
    try {
      renderTemplate();
      const desktop = await screen.findByTestId('profile-desktop-surface');
      const home = within(desktop).getByTestId('profile-primary-tab-profile');
      const about = within(desktop).getByTestId('profile-primary-tab-about');
      await waitFor(() =>
        expect(home).toHaveAttribute('href', '/timwhite?source=qr')
      );
      expect(about).toHaveAttribute('href', '/timwhite?mode=about&source=qr');
    } finally {
      window.history.replaceState(null, '', '/');
    }
  });

  it('renders the desktop surface beside the compact one with no flag (JOV-16765)', async () => {
    renderTemplate();

    expect(
      await screen.findByTestId('profile-desktop-surface')
    ).toBeInTheDocument();
    expect(screen.getByTestId('profile-compact-surface')).toBeInTheDocument();
  });

  it('hands a wide hero banner to the desktop surface (JOV-17937)', async () => {
    renderTemplate({
      profileHeroBanner: {
        url: '/images/mock-profile/banner-wide.webp',
        width: 2400,
        height: 800,
      },
    });

    expect(
      await screen.findByTestId('profile-desktop-hero-banner')
    ).toBeInTheDocument();
    expect(screen.getByTestId('profile-desktop-identity')).toHaveAttribute(
      'data-hero',
      'banner'
    );
  });

  it('offers no credits on the artist page or in its menu', async () => {
    renderTemplate({});

    const surface = await screen.findByTestId('profile-compact-surface');
    await userEvent.click(
      within(surface).getByRole('button', { name: 'Menu' })
    );
    await screen.findByRole('button', { name: 'Share Profile' });
    expect(screen.queryByRole('button', { name: /credits/i })).toBeNull();
  });

  it('canonicalizes ?mode=tour to Home when there are no upcoming events (JOV-14241)', async () => {
    window.history.replaceState(null, '', '/tim?mode=tour&source=qr');
    const pushSpy = vi.spyOn(window.history, 'pushState');
    try {
      renderTemplate({ mode: 'tour', tourDates: [] });

      expect(
        await screen.findByTestId('profile-compact-surface')
      ).toBeInTheDocument();
      // useCanonicalProfileMode replaces the entry in place and keeps source.
      await waitFor(() =>
        expect(window.location.pathname + window.location.search).toBe(
          '/tim?source=qr'
        )
      );
      expect(pushSpy).not.toHaveBeenCalled();
    } finally {
      pushSpy.mockRestore();
      window.history.replaceState(null, '', '/');
    }
  });
});
