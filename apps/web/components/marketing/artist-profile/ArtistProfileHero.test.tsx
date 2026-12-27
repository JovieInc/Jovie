import { render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ARTIST_PROFILE_COPY } from '@/data/artistProfileCopy';

// Render next/image as a plain img so JSDOM can render the hero media
vi.mock('next/image', () => ({
  default: vi
    .fn()
    .mockImplementation(
      ({
        src,
        alt,
        priority: _p,
        fill: _f,
        blurDataURL: _b,
        placeholder: _ph,
        quality: _q,
        unoptimized: _u,
        ...rest
      }: Record<string, unknown>) => (
        <img src={src as string} alt={alt as string} {...rest} />
      )
    ),
}));

import { ArtistProfileHero } from './ArtistProfileHero';
import storyMeta from './ArtistProfileHero.stories';
// The hero loads the profile on demand; have it ready before the first render.
import './ArtistProfileHeroScreen';

describe('ArtistProfileHero', () => {
  it('renders the shared phone hero with one claim action and the live profile', async () => {
    render(<ArtistProfileHero hero={ARTIST_PROFILE_COPY.hero} />);

    expect(
      screen.getByRole('heading', {
        level: 1,
        name: ARTIST_PROFILE_COPY.hero.headline.replace('\n', ' '),
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', {
        name: ARTIST_PROFILE_COPY.hero.ctaLabel,
      })
    ).toHaveAttribute('data-testid', 'homepage-primary-cta');
    // Secondary CTA stays sentence case (JOV-14240).
    expect(
      screen.getByRole('link', {
        name: ARTIST_PROFILE_COPY.hero.secondaryCtaLabel,
      })
    ).toHaveTextContent('See how it adapts');

    const hero = screen.getByTestId('marketing-section-hero');
    expect(hero).toHaveAttribute(
      'data-marketing-variant',
      'split-screenshot-right'
    );
    expect(hero).toHaveAttribute(
      'data-marketing-owner',
      'apps/web/components/marketing/artist-profile/ArtistProfileHero.tsx'
    );
    const profile = within(
      screen.getByTestId('artist-profile-hero-product')
    ).getByRole('img', { name: /Ivo Lindqvist’s Jovie Profile/ });
    await waitFor(() => expect(profile).toHaveTextContent('Night Ferry'));
    expect(profile.firstElementChild).toHaveAttribute('inert');
    const backdrop = hero.parentElement?.querySelector(
      '.marketing-feature-hero__backdrop'
    );
    expect(backdrop).toHaveAttribute('aria-hidden', 'true');
    expect(backdrop?.querySelector('img')?.getAttribute('src')).toContain(
      'white-building'
    );
    expect(
      hero.querySelector('.marketing-feature-hero__light')
    ).not.toBeInTheDocument();
  });

  it('keeps the adjacent Storybook receipt bound to the production fixture', () => {
    expect(storyMeta.component).toBe(ArtistProfileHero);
    expect(storyMeta.args?.hero).toBe(ARTIST_PROFILE_COPY.hero);
  });
});
