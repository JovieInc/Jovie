import { act, render, screen } from '@testing-library/react';
import { type ReactNode, use } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { HOMEPAGE_PROFILE_PREVIEW_TOUR_DATES } from '@/components/features/home/homepage-profile-preview-fixture';
import type { TourDateViewModel } from '@/lib/tour-dates/types';
import { PublicProfileFixture } from './PublicProfileFixture';
import { ProfilePhoneTransferContext } from './profile-phone-transfer-context';

vi.mock('@/features/profile/ClaimBanner', () => ({
  ClaimBanner: ({
    displayName,
    prefetch,
    variant,
  }: {
    displayName: string;
    prefetch?: boolean;
    variant?: string;
  }) => (
    <div
      data-testid='public-claim-banner'
      data-prefetch={String(prefetch)}
      data-variant={variant}
    >
      {displayName}
    </div>
  ),
}));

vi.mock('@/features/profile/templates/ProfileCompactTemplate', () => ({
  ProfileCompactTemplate: ({
    artist,
    embeddedPreview,
    profileBanner,
    tourDates,
    showPayButton,
    releaseCredits,
    releases,
    allowFanCapture,
    profileHeroBanner,
    socialLinks,
    latestRelease,
  }: {
    artist: {
      name: string;
      image_url?: string | null;
      spotify_url?: string | null;
    };
    socialLinks?: readonly { platform: string }[];
    latestRelease?: unknown;
    embeddedPreview: boolean;
    profileBanner: ReactNode;
    tourDates: readonly TourDateViewModel[];
    showPayButton?: boolean;
    releaseCredits?: readonly unknown[];
    releases?: readonly { title: string }[];
    allowFanCapture?: boolean;
    profileHeroBanner?: { url: string } | null;
  }) => (
    <div
      data-preview={String(embeddedPreview)}
      data-testid='profile-template'
      data-phone-handle={use(ProfilePhoneTransferContext)}
      data-tour-dates={String(tourDates.length)}
      data-show-pay={String(Boolean(showPayButton))}
      data-release-credits={String(releaseCredits?.length ?? 0)}
      data-fan-capture={String(Boolean(allowFanCapture))}
      data-release-titles={(releases ?? []).map(r => r.title).join('|')}
      data-hero-banner={profileHeroBanner?.url ?? ''}
      data-image={artist.image_url ?? ''}
      data-spotify={artist.spotify_url ?? ''}
      data-platforms={(socialLinks ?? []).map(l => l.platform).join('|')}
      data-latest-release={String(Boolean(latestRelease))}
    >
      <h1>{artist.name}</h1>
      {profileBanner}
    </div>
  ),
}));

describe('PublicProfileFixture', () => {
  it.each(['phone', 'phone-and-ask'] as const)(
    'uses the shared %s utility policy',
    utilities => {
      render(<PublicProfileFixture utilities={utilities} />);
      expect(screen.getByTestId('profile-template')).toHaveAttribute(
        'data-phone-handle',
        'unfazed'
      );
    }
  );

  it.each([
    ['one', 1],
    ['none', 0],
  ] as const)(
    'trims the catalog to %s release for desktop fill checks (JOV-17937)',
    (releases, count) => {
      render(<PublicProfileFixture releases={releases} />);
      const titles = screen
        .getByTestId('profile-template')
        .getAttribute('data-release-titles');
      expect(titles ? titles.split('|') : []).toHaveLength(count);
    }
  );

  it('gives the profile a real wide banner only when asked (JOV-17937)', () => {
    const { unmount } = render(<PublicProfileFixture />);
    expect(screen.getByTestId('profile-template')).toHaveAttribute(
      'data-hero-banner',
      ''
    );
    unmount();
    render(<PublicProfileFixture banner />);
    expect(screen.getByTestId('profile-template')).toHaveAttribute(
      'data-hero-banner',
      '/images/mock-profile/banner-wide.webp'
    );
  });

  it('renders the single-word clipping regression through the real fixture props', () => {
    render(<PublicProfileFixture displayName='UNMARKED' />);

    expect(
      screen.getByRole('heading', { name: 'UNMARKED' })
    ).toBeInTheDocument();
    expect(screen.getByTestId('public-claim-banner')).toHaveTextContent(
      'UNMARKED'
    );
  });
  it('paints the profile content in server HTML before JavaScript runs', () => {
    const html = renderToString(<PublicProfileFixture state='claimed' />);
    expect(html).toContain('data-testid="profile-template"');
    expect(html).toContain('<h1>Unfazed</h1>');
  });
  it('keeps the short unclaimed fixture source-backed', () => {
    render(<PublicProfileFixture />);

    expect(screen.getByTestId('profile-template')).toHaveAttribute(
      'data-preview',
      'false'
    );
    expect(
      screen.getByRole('heading', { name: 'Unfazed' })
    ).toBeInTheDocument();
    expect(screen.getByTestId('public-claim-banner')).toHaveTextContent(
      'Unfazed'
    );
    expect(screen.getByTestId('public-claim-banner')).toHaveAttribute(
      'data-prefetch',
      'false'
    );
    expect(screen.getByTestId('profile-template')).toHaveAttribute(
      'data-show-pay',
      'true'
    );
    expect(screen.getByTestId('profile-template')).toHaveAttribute(
      'data-release-credits',
      '1'
    );
  });

  it('renders a featured release plus forty songs for the scroll recording', () => {
    render(<PublicProfileFixture demoArtist releases='forty' />);
    expect(
      screen
        .getByTestId('profile-template')
        .getAttribute('data-release-titles')
        ?.split('|')
    ).toHaveLength(41);
  });

  it('loads the shared demo artist for featured-shelf admission cases', () => {
    render(<PublicProfileFixture demoArtist />);
    expect(
      screen.getByRole('heading', { name: 'Ivo Lindqvist' })
    ).toBeInTheDocument();
    expect(screen.getByTestId('profile-template')).toHaveAttribute(
      'data-latest-release',
      'true'
    );
  });

  it('exercises the maximum-name and claimed neighbors', () => {
    render(<PublicProfileFixture longName state='claimed' />);

    expect(
      screen.getByRole('heading', {
        name: 'The Extraordinary Midnight Radio Orchestra',
      })
    ).toBeInTheDocument();
  });

  it('exercises direct claim intent without changing the verified-claim default', () => {
    const previousHref = window.location.href;
    window.history.replaceState(null, '', '/unfazed?claim=1');
    try {
      const { rerender } = render(
        <PublicProfileFixture state='unclaimed-direct' />
      );
      expect(screen.getByTestId('public-claim-banner')).toHaveAttribute(
        'data-variant',
        'claim_intent'
      );
      act(() => window.history.replaceState(null, '', '/unfazed'));
      expect(screen.getByTestId('public-claim-banner')).toHaveAttribute(
        'data-variant',
        'organic'
      );
      rerender(<PublicProfileFixture />);
      expect(screen.getByTestId('public-claim-banner')).toHaveAttribute(
        'data-variant',
        'verified_claim'
      );
    } finally {
      window.history.replaceState(null, '', previousHref);
    }
  });

  it('forwards the selected event dataset to the profile template', () => {
    const populatedDates = HOMEPAGE_PROFILE_PREVIEW_TOUR_DATES.slice(0, 1);
    const { rerender } = render(
      <PublicProfileFixture tourDates={populatedDates} />
    );

    expect(screen.getByTestId('profile-template')).toHaveAttribute(
      'data-tour-dates',
      '1'
    );

    rerender(<PublicProfileFixture tourDates={[]} />);

    expect(screen.getByTestId('profile-template')).toHaveAttribute(
      'data-tour-dates',
      '0'
    );
  });

  it('mounts the desktop rail and overlong titles only when asked', () => {
    const { rerender } = render(<PublicProfileFixture />);
    const template = () => screen.getByTestId('profile-template');
    expect(template()).toHaveAttribute('data-fan-capture', 'false');
    expect(template().getAttribute('data-release-titles')).not.toContain(
      'Extended Midnight Radio Orchestra Remix'
    );

    rerender(<PublicProfileFixture fanCapture longTitles />);
    expect(template()).toHaveAttribute('data-fan-capture', 'true');
    const titles = template().getAttribute('data-release-titles') ?? '';
    expect(titles.split('|').every(t => t.endsWith('Orchestra Remix)'))).toBe(
      true
    );
  });

  it('drops every music source when asked, so Music has nothing to open (JOV-17936)', () => {
    render(<PublicProfileFixture noMusic />);
    const template = screen.getByTestId('profile-template');
    expect(template).toHaveAttribute('data-release-titles', '');
    expect(template).toHaveAttribute('data-latest-release', 'false');
    expect(template).toHaveAttribute('data-spotify', '');
    expect(template.getAttribute('data-platforms')).not.toMatch(
      /spotify|youtube/
    );
    expect(template.getAttribute('data-platforms')).toContain('instagram');
  });

  it('renders an invented artist with no photo for shareable captures', () => {
    render(<PublicProfileFixture invented />);
    expect(
      screen.getByRole('heading', { level: 1, name: 'Nova Reyes' })
    ).toBeInTheDocument();
    expect(screen.getByTestId('profile-template')).toHaveAttribute(
      'data-image',
      ''
    );
  });
});
