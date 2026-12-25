import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import {
  MARKETING_FEATURE_HERO_BACKDROPS,
  MarketingFeatureHeroBackdrop,
} from './MarketingFeatureHeroBackdrop';

describe('MarketingFeatureHeroBackdrop', () => {
  it.each(MARKETING_FEATURE_HERO_BACKDROPS)(
    'draws the baked %s file as a hidden, decorative picture',
    async picture => {
      const { container } = render(
        <MarketingFeatureHeroBackdrop picture={picture} />
      );
      await expectNoA11yViolations(container);
      const backdrop = container.firstElementChild;
      expect(backdrop).toHaveClass('marketing-feature-hero__backdrop');
      expect(backdrop).toHaveAttribute('aria-hidden', 'true');
      const image = container.querySelector('img');
      expect(image).toHaveAttribute(
        'src',
        `/img/demo-artists/ivo-lindqvist/backdrops/${picture}.webp`
      );
      expect(image).toHaveAttribute('alt', '');
      expect(image).toHaveAttribute('width', '640');
    }
  );
});
