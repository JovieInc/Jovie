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
  it('renders one featured card from the registered artist catalog', () => {
    render(<DemoPublicProfileSurface />);

    const release = INTERNAL_DJ_DEMO_PERSONA.releases.find(
      entry => entry.id === 'ivo-night-ferry'
    );
    if (!release)
      throw new Error('Registered demo catalog is missing Night Ferry');
    const cards = screen.getAllByTestId('profile-pac');
    expect(cards).toHaveLength(1);
    const card = cards[0];
    expect(card).toHaveAttribute('data-presentation', 'featured');
    expect(card).toHaveTextContent(release.title);
    expect(
      within(card).getByRole('link', { name: 'Listen now' })
    ).toHaveAttribute(
      'href',
      `/${INTERNAL_DJ_DEMO_PERSONA.profile.handle}/${release.slug}`
    );
    expect(screen.queryByTestId('profile-home-carousel')).toBeNull();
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
