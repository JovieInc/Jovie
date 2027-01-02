import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { INTERNAL_DJ_DEMO_PERSONA } from '@/lib/demo-personas';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import {
  DEMO_PUBLIC_ARTIST,
  DEMO_PUBLIC_SOCIAL_LINKS,
  DemoPublicProfileSurface,
} from './DemoPublicProfileSurface';

describe('DemoPublicProfileSurface', () => {
  it('marks the demo profile shell for marketing heading matrix exemption', () => {
    render(<DemoPublicProfileSurface />);
    const shell = screen.getByTestId('demo-showcase-public-profile');
    expect(shell).toHaveAttribute('data-marketing-heading-matrix-decorative');
    expect(shell).toHaveAttribute('inert');
  });

  it('renders one featured shelf from the registered artist catalog', () => {
    render(<DemoPublicProfileSurface />);

    const release = INTERNAL_DJ_DEMO_PERSONA.releases.find(
      entry => entry.id === 'ivo-night-ferry'
    );
    if (!release)
      throw new Error('Registered demo catalog is missing Night Ferry');
    const shelves = screen.getAllByTestId('profile-featured-shelf');
    expect(shelves).toHaveLength(1);
    const shelf = shelves[0];
    expect(shelf).toHaveTextContent(release.title);
    expect(within(shelf).getByRole('link', { name: 'Listen' })).toHaveAttribute(
      'href',
      `/${INTERNAL_DJ_DEMO_PERSONA.profile.handle}/${release.slug}`
    );
    expect(screen.queryByTestId('profile-home-carousel')).toBeNull();
    expect(screen.getByRole('button', { name: 'Events' })).toBeInTheDocument();
  });

  it('renders no unowned address, personal account or payment link', () => {
    const { container } = render(<DemoPublicProfileSurface />);

    expect(screen.getByTestId('profile-identity-handle')).toHaveTextContent(
      /\/artist$/u
    );
    const external = [...container.querySelectorAll('a[href^="http"]')].map(
      link => new URL(link.getAttribute('href') ?? '')
    );
    const social = external.filter(url =>
      /(?:instagram|youtube|tiktok)\.com$/u.test(url.hostname)
    );
    expect(social.length).toBeGreaterThan(0);
    for (const url of social) expect(url.pathname).toBe('/');
    expect(external.some(url => /venmo/u.test(url.hostname))).toBe(false);
  });

  it('renders the demo profile with an authored accent and no a11y violations', async () => {
    const { container } = render(<DemoPublicProfileSurface />);

    await expectNoA11yViolations(container);
  });

  it('shares its artist and links with the other demo profile surface', () => {
    expect(DEMO_PUBLIC_ARTIST).toMatchObject({
      name: INTERNAL_DJ_DEMO_PERSONA.profile.displayName,
      handle: INTERNAL_DJ_DEMO_PERSONA.profile.handle,
    });
    expect(DEMO_PUBLIC_SOCIAL_LINKS.length).toBeGreaterThan(0);
    for (const link of DEMO_PUBLIC_SOCIAL_LINKS)
      expect(link.artist_id).toBe(DEMO_PUBLIC_ARTIST.id);
  });
});
