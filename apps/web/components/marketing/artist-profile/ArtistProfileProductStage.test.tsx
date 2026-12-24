import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ARTIST_PROFILE_COPY } from '@/data/artistProfileCopy';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { MarketingShippedSitesShowcase } from '../MarketingShippedSitesShowcase';
import { ArtistProfileCaptureSection } from './ArtistProfileCaptureSection';
import { ArtistProfileHowItWorks } from './ArtistProfileHowItWorks';
import { ArtistProfileOutcomesCarousel } from './ArtistProfileOutcomesCarousel';

const COPY = ARTIST_PROFILE_COPY;

describe('/artist-profiles sections with one proving picture', () => {
  it('shows each outcome as the profile state that delivers it, with no rules between', async () => {
    const { container } = render(
      <ArtistProfileOutcomesCarousel
        outcomes={COPY.outcomes}
        modes={COPY.adaptive.modes}
      />
    );
    expect(
      screen.getByTestId('marketing-section-feature-grid')
    ).toHaveAttribute('data-marketing-variant', '4-equal');
    const cards = screen.getAllByTestId('artist-profile-outcome-card');
    expect(cards).toHaveLength(4);
    for (const card of cards) {
      expect(within(card).getAllByRole('img')).toHaveLength(1);
      expect(card.className).not.toMatch(/border|divide/);
    }
    await expectNoA11yViolations(container);
  });

  it('centres the capture words over one sign-up sheet, never a working form', async () => {
    const { container } = render(
      <ArtistProfileCaptureSection capture={COPY.capture} layout='stage' />
    );
    expect(screen.getByTestId('marketing-section-capture')).toHaveAttribute(
      'data-marketing-variant',
      'centered-demo'
    );
    expect(screen.getAllByRole('img')).toHaveLength(1);
    expect(container.querySelector('input, button')).toBeNull();
    await expectNoA11yViolations(container);
  });

  it('shows the real first setup step above the three step titles', async () => {
    const { container } = render(
      <ArtistProfileHowItWorks howItWorks={COPY.howItWorks} layout='stage' />
    );
    expect(
      screen.getByTestId('marketing-section-how-it-works')
    ).toHaveAttribute('data-marketing-variant', '3-step-strip');
    expect(
      screen
        .getAllByRole('heading', { level: 3 })
        .map(heading => heading.textContent)
    ).toEqual(COPY.howItWorks.steps.map(step => step.title));
    await expectNoA11yViolations(container);
  });

  it('shows one whole profile in the showcase', async () => {
    const { container } = render(
      <MarketingShippedSitesShowcase layout='stage' />
    );
    expect(
      screen.getByTestId('marketing-section-product-gallery')
    ).toHaveAttribute('data-marketing-variant', 'single-stage');
    expect(screen.queryAllByTestId('shipped-site-tile')).toHaveLength(0);
    await expectNoA11yViolations(container);
  });
});
