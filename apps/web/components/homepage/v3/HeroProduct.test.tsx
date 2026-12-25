import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  HOMEPAGE_HERO_OPEN_RELEASE,
  HOMEPAGE_HERO_RELEASES,
} from '@/data/homepageHeroProduct';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { HeroArtistPage, HeroWorkspace } from './HeroProduct';

describe('HeroProduct', () => {
  it('renders the Work table with its first release open in the panel', async () => {
    const { container } = render(<HeroWorkspace />);
    const rows = container.querySelectorAll('tbody tr');
    expect(rows).toHaveLength(HOMEPAGE_HERO_RELEASES.length);
    expect(container.querySelectorAll('.hv3-hp-row--open')).toHaveLength(1);
    expect(container.querySelector('.hv3-hp-row--open')).toHaveTextContent(
      HOMEPAGE_HERO_OPEN_RELEASE.title
    );
    expect(
      container.querySelector('[data-hero-product="release-panel"]')
    ).toHaveTextContent(HOMEPAGE_HERO_OPEN_RELEASE.title);
    expect(container.querySelector('[data-status-cell="info"]')).not.toBeNull();
    for (const image of container.querySelectorAll('img')) {
      expect(image.getAttribute('src')).toContain('demo-artists');
    }
    await expectNoA11yViolations(container);
  });

  it('lists only live releases on the public page', async () => {
    const { container } = render(<HeroArtistPage />);
    expect(container).toHaveTextContent('Example creator');
    const scheduled = HOMEPAGE_HERO_RELEASES.filter(
      release => release.status === 'scheduled'
    );
    for (const release of scheduled) {
      expect(container).not.toHaveTextContent(release.title);
    }
    expect(container.querySelectorAll('.hv3-hp-page__list li')).toHaveLength(4);
    await expectNoA11yViolations(container);
  });
});
