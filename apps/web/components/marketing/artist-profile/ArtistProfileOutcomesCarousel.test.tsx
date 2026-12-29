import { render, screen, within } from '@testing-library/react';
import { beforeAll, describe, expect, it } from 'vitest';
import { ARTIST_PROFILE_COPY } from '@/data/artistProfileCopy';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ArtistProfileOutcomePay } from './ArtistProfileOutcomePay';
import { ArtistProfileOutcomesCarousel } from './ArtistProfileOutcomesCarousel';

const OUTCOMES = ARTIST_PROFILE_COPY.outcomes;
const PHONES = {
  modes: ARTIST_PROFILE_COPY.adaptive.modes,
  paySheet: <ArtistProfileOutcomePay />,
};

// The pay sheet loads on demand; have it ready before the first render.
beforeAll(() => import('../PaySheetPreview'));

describe('ArtistProfileOutcomesCarousel', () => {
  it('renders at most four outcome rows under the header without step numerals', async () => {
    const { container } = render(
      <ArtistProfileOutcomesCarousel outcomes={OUTCOMES} />
    );

    expect(
      screen.getByRole('heading', { name: OUTCOMES.headline })
    ).toBeInTheDocument();
    const ledger = screen.getByRole('list', { name: 'Audience Outcomes' });
    const rows = within(ledger).getAllByRole('listitem');
    expect(rows).toHaveLength(Math.min(4, OUTCOMES.landingCards.length));
    expect(within(rows[0]).queryByText(/^0[1-9]$/)).not.toBeInTheDocument();
    expect(
      within(rows[0]).getByRole('heading', {
        name: OUTCOMES.landingCards[0].title,
      })
    ).toBeInTheDocument();
    expect(
      screen.getByTestId('marketing-section-feature-grid')
    ).toHaveAttribute('data-marketing-variant', '4-ledger');
    await expectNoA11yViolations(container);
  });

  it('keeps the header and an empty ledger when there are no cards', async () => {
    const { container } = render(
      <ArtistProfileOutcomesCarousel
        outcomes={{ ...OUTCOMES, landingCards: [] }}
      />
    );

    expect(
      screen.getByRole('heading', { name: OUTCOMES.headline })
    ).toBeInTheDocument();
    expect(screen.queryAllByTestId('artist-profile-outcome-card')).toHaveLength(
      0
    );
    await expectNoA11yViolations(container);
  });

  it('keeps long copy whole and stays axe-clean', async () => {
    const description = `${OUTCOMES.landingCards[0].description} ${OUTCOMES.landingCards[0].description}`;
    const { container } = render(
      <ArtistProfileOutcomesCarousel
        outcomes={{
          ...OUTCOMES,
          landingCards: [{ ...OUTCOMES.landingCards[0], description }],
        }}
      />
    );

    expect(screen.getByText(description)).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('renders Arabic copy in a right-to-left document', async () => {
    const { container } = render(
      <div dir='rtl' lang='ar'>
        <ArtistProfileOutcomesCarousel
          outcomes={{ ...OUTCOMES, headline: 'مبني حول نتائج الجمهور.' }}
        />
      </div>
    );

    expect(
      screen.getByRole('heading', { name: 'مبني حول نتائج الجمهور.' })
    ).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('shows Support as the live pay sheet for the demo artist, never a real person', async () => {
    const { container } = render(
      <ArtistProfileOutcomesCarousel
        outcomes={ARTIST_PROFILE_COPY.outcomes}
        phones={PHONES}
      />
    );
    const support = await screen.findByRole('img', { name: /^The pay screen/ });
    expect(support).toHaveTextContent('Pay Ivo Lindqvist');
    expect(container.innerHTML).not.toMatch(/tim-white|Tim White/);
  });

  it('shows each outcome as the profile state that delivers it, with no rules between', async () => {
    const { container } = render(
      <ArtistProfileOutcomesCarousel
        outcomes={ARTIST_PROFILE_COPY.outcomes}
        phones={PHONES}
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
});
