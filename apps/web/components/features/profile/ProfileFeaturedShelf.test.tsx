import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ProfileFeaturedShelf } from './ProfileFeaturedShelf';
import { ProfileIllustration } from './ProfileIllustration';
import {
  SHELF_LISTEN_CTA,
  SHELF_UPCOMING_CTA,
} from './profile-featured-shelf-copy';

const RELEASE = {
  title: 'Night Ferry',
  slug: 'night-ferry',
  artworkUrl: '/images/avatars/tim-white.jpg',
  releaseType: 'single',
  releaseDate: new Date().toISOString().slice(0, 4) + '-01-01',
} as const;

describe('ProfileFeaturedShelf', () => {
  it('shows a release without a destination in an illustration', () => {
    render(
      <ProfileIllustration value>
        <ProfileFeaturedShelf
          artistHandle='artist'
          release={{ ...RELEASE, releaseDate: null }}
        />
      </ProfileIllustration>
    );
    expect(screen.getByText('Listen').closest('a')).toBeNull();
  });
  it('switches the shelf at midnight in the saved zone', ({
    onTestFinished,
  }) => {
    vi.useFakeTimers({ now: new Date('2027-01-08T07:59Z') });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    render(
      <ProfileFeaturedShelf
        artistHandle='artist'
        release={{
          ...RELEASE,
          releaseDate: '2027-01-08',
          releaseTimeZone: 'America/Los_Angeles',
        }}
      />
    );
    expect(
      screen.getByRole('link', { name: SHELF_UPCOMING_CTA })
    ).toBeVisible();
  });
  it.each([
    ['tomorrow', '2026-12-26T00:00:00Z', SHELF_UPCOMING_CTA],
    ['today', '2026-12-25T23:59:00Z', SHELF_LISTEN_CTA],
    ['undated', null, SHELF_LISTEN_CTA],
  ] as const)('opens the release page for %s', (_, releaseDate, label) => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-25T08:00:00Z'));
      render(
        <ProfileFeaturedShelf
          artistHandle='artist'
          release={{ ...RELEASE, releaseDate }}
        />
      );
      expect(screen.getByRole('link', { name: label })).toHaveAttribute(
        'href',
        '/artist/night-ferry'
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows the cover, title, date line and Listen', async () => {
    const { container } = render(
      <ProfileFeaturedShelf artistHandle='artist' release={RELEASE} />
    );

    expect(
      screen.getByTestId('profile-featured-shelf-title')
    ).toHaveTextContent('Night Ferry');
    expect(screen.getByTestId('profile-featured-shelf-meta')).toHaveTextContent(
      'Single, January 1'
    );
    expect(
      screen.getByRole('link', { name: SHELF_LISTEN_CTA })
    ).toHaveAttribute('href', '/artist/night-ferry');
    const cover = screen.getByTestId('profile-featured-shelf-cover');
    expect(cover).toBeVisible();
    expect(cover.querySelector('img')).toHaveAttribute('width', '120');
    expect(cover.querySelector('img')).toHaveAttribute('height', '120');
    await expectNoA11yViolations(container);
  });

  it('drops the square when the release has no picture', async () => {
    const { container } = render(
      <ProfileFeaturedShelf
        artistHandle='artist'
        release={{ ...RELEASE, artworkUrl: null }}
      />
    );

    expect(screen.queryByTestId('profile-featured-shelf-cover')).toBeNull();
    expect(screen.getByTestId('profile-featured-shelf')).toHaveAttribute(
      'data-artwork',
      'none'
    );
    await expectNoA11yViolations(container);
  });

  it('marks a long title so it can wrap at 18px', async () => {
    const { container } = render(
      <ProfileFeaturedShelf
        artistHandle='artist'
        release={{
          ...RELEASE,
          title: 'Glass Coast (Harbour Lights Remix)',
        }}
      />
    );

    expect(screen.getByTestId('profile-featured-shelf-title')).toHaveAttribute(
      'data-long',
      'true'
    );
    await expectNoA11yViolations(container);
  });
});
