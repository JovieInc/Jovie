import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ProfileFeaturedShelf } from './ProfileFeaturedShelf';

const RELEASE = {
  title: 'Night Ferry',
  slug: 'night-ferry',
  artworkUrl: '/images/avatars/tim-white.jpg',
  releaseType: 'single',
  releaseDate: '2026-12-12T00:00:00.000Z',
} as const;

describe('ProfileFeaturedShelf', () => {
  it('shows the cover, title, date line and Listen', async () => {
    const { container } = render(
      <ProfileFeaturedShelf artistHandle='artist' release={RELEASE} />
    );

    expect(
      screen.getByTestId('profile-featured-shelf-title')
    ).toHaveTextContent('Night Ferry');
    expect(screen.getByTestId('profile-featured-shelf-meta')).toHaveTextContent(
      'Single, December 12'
    );
    expect(screen.getByRole('link', { name: 'Listen' })).toHaveAttribute(
      'href',
      '/artist/night-ferry'
    );
    expect(screen.getByTestId('profile-featured-shelf-cover')).toBeVisible();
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

  it('marks a long title so it can wrap at 19px', async () => {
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
