import { render, screen, within } from '@testing-library/react';
import { beforeAll, describe, expect, it } from 'vitest';
import { ARTIST_PROFILE_COPY } from '@/data/artistProfileCopy';
import { ARTIST_PROFILE_SECTION_ORDER } from '@/data/artistProfilePageOrder';
import { formatArtistProfilesHeroHeadline } from '@/lib/marketing/positioning-hero.server';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ArtistProfileLandingRoute } from './ArtistProfileLandingRoute';
import storyMeta from './ArtistProfileLandingRoute.stories';

const pictureName = (picture: HTMLElement) =>
  picture.getAttribute('aria-label') ?? picture.getAttribute('alt');

// The pay sheet loads on demand; have it ready before the first render.
beforeAll(() => import('../PaySheetPreview'));

describe('ArtistProfileLandingRoute', () => {
  it('renders canon positioning headline when positioningHero is provided', () => {
    const positioningHero = {
      variantId: 'v1-artist-profiles',
      headline: formatArtistProfilesHeroHeadline(
        'Artist profiles that turn each release into fans'
      ),
    };
    render(
      <ArtistProfileLandingRoute
        {...storyMeta.args}
        positioningHero={positioningHero}
      />
    );
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: positioningHero.headline.replace('\n', ' '),
      })
    ).toBeInTheDocument();
  });

  it('mounts every landing section inside the artist-profiles page shell', async () => {
    const { container } = render(
      <ArtistProfileLandingRoute {...storyMeta.args} />
    );
    expect(
      container.querySelector('.artist-profiles-home-system')
    ).not.toBeNull();
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: ARTIST_PROFILE_COPY.hero.headline.replace('\n', ' '),
      })
    ).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    for (const { testId } of ARTIST_PROFILE_SECTION_ORDER) {
      expect(screen.getByTestId(testId)).toBeInTheDocument();
    }
    await expectNoA11yViolations(container);
  });

  it('sends the quiet hero link to every outcome, each on its own profile state', async () => {
    render(<ArtistProfileLandingRoute {...storyMeta.args} />);
    const pay = await screen.findByRole('img', { name: /^The pay screen/ });
    expect(pay).toHaveTextContent('Pay Ivo Lindqvist');
    const target = screen
      .getByRole('link', { name: ARTIST_PROFILE_COPY.hero.secondaryCtaLabel })
      .getAttribute('href');
    const outcomes = document.querySelector<HTMLElement>(String(target));
    expect(outcomes).not.toBeNull();
    const cards = within(outcomes as HTMLElement).getAllByTestId(
      'artist-profile-outcome-card'
    );
    expect(
      cards.map(card => [
        within(card).getByRole('heading', { level: 3 }).textContent,
        pictureName(within(card).getByRole('img')),
      ])
    ).toEqual([
      ['Listen', expect.stringContaining('Listen now button')],
      ['Show Up', expect.stringContaining('upcoming shows')],
      ['Support', expect.stringContaining('The pay screen')],
      ['Stay Close', expect.stringContaining('before Paper Satellites is out')],
    ]);
  });
});
