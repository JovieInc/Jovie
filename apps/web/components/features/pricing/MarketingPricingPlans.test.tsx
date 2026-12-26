import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getMarketingPlanHref,
  getVisibleMarketingPricingPlans,
} from '@/data/marketingPricingPlans';
import { ARTIST_VISIBILITY_OFFER_CONTRACT_ID } from '@/lib/billing/offer-truth';
import { buildPriceLockView } from '@/lib/billing/price-lock-view';
import {
  getPaidPlanAdditionNames,
  PUBLIC_PRICING_COMPARISON,
} from '@/lib/billing/public-pricing-features';
import {
  PLAN_PRICES,
  PRO_PLAN_DISPLAY_NAME as PRO_NAME,
} from '@/lib/config/plan-prices';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { MarketingPricingPlans } from './MarketingPricingPlans';

const auth = vi.hoisted(() => ({ isSignedIn: false, fetchPriceLock: vi.fn() }));
vi.mock('@/hooks/useClerkSafe', () => ({
  useAuthSafe: () => ({ isSignedIn: auth.isSignedIn }),
}));
vi.mock('@/lib/queries/usePriceLockQuery', () => ({
  fetchPriceLock: auth.fetchPriceLock,
}));

beforeEach(() => {
  auth.isSignedIn = false;
  auth.fetchPriceLock.mockReset();
});

describe('MarketingPricingPlans signed-in price lock', () => {
  it('shows a signed-in person their locked price on the Pro card', async () => {
    auth.isSignedIn = true;
    auth.fetchPriceLock.mockResolvedValue(
      buildPriceLockView({
        plan: 'pro',
        priceVersionId: 'old',
        currency: 'usd',
        monthlyAmountCents: 900,
        yearlyAmountCents: null,
        stripePriceIdMonthly: 'price_9',
        stripePriceIdYearly: null,
        source: 'signup',
        lockedAt: '2026-10-29T00:00:00.000Z',
      })
    );
    render(<MarketingPricingPlans variant='tier-cards-neutral' />);
    await waitFor(() =>
      expect(screen.getByTestId('locked-plan-price')).toHaveTextContent('$9/mo')
    );
    expect(screen.getByTestId('price-lock-note')).toHaveTextContent(
      'Your price is locked at $9/mo.'
    );
  });

  it('shows the list price to a signed-out visitor', () => {
    render(<MarketingPricingPlans variant='tier-cards-neutral' />);
    expect(screen.queryByTestId('locked-plan-price')).toBeNull();
    expect(auth.fetchPriceLock).not.toHaveBeenCalled();
  });
});

describe('MarketingPricingPlans', () => {
  it('locks the public plan cards to the Artist Visibility offer', () => {
    const { container } = render(
      <MarketingPricingPlans variant='tier-cards-neutral' />
    );

    expect(
      container.querySelector(
        `[data-offer-contract="${ARTIST_VISIBILITY_OFFER_CONTRACT_ID}"]`
      )
    ).not.toBeNull();
    expect(screen.getByText(PRO_NAME)).toBeInTheDocument();
    expect(screen.getByText(`$${PLAN_PRICES.pro.monthly}`)).toBeInTheDocument();
    expect(screen.queryByText('Max')).not.toBeInTheDocument();
    expect(screen.queryByText('$149')).not.toBeInTheDocument();
    const proCard = screen.getByTestId('marketing-pricing-plan-pro');
    const proBullets = Array.from(
      proCard.querySelectorAll('.marketing-pricing-plan-card__features li')
    ).map(li => li.textContent);
    // Paid card lists exactly what the comparison table says it adds over Free.
    expect(proBullets).toEqual([...getPaidPlanAdditionNames()]);
    expect(proBullets.length).toBeGreaterThan(0);
    expect(proBullets).toContain('Pre-release & countdown pages');
    const freeCard = screen.getByTestId('marketing-pricing-plan-free');
    for (const bullet of proBullets) {
      expect(freeCard.textContent).not.toContain(bullet);
    }
    for (const li of container.querySelectorAll(
      '.marketing-pricing-plan-card__features li'
    )) {
      expect(li.querySelector('svg')).toBeNull();
    }
  });

  it('never uses the word fan in public pricing feature labels', () => {
    const labels = PUBLIC_PRICING_COMPARISON.flatMap(category =>
      category.features.map(feature => feature.name)
    );
    expect(labels.length).toBeGreaterThan(0);
    for (const label of labels) {
      expect(label).not.toMatch(/\bfans?\b/i);
    }
  });

  it('renders no eyebrow badge pill above the plan name', () => {
    const { container } = render(
      <MarketingPricingPlans variant='tier-cards-neutral' />
    );

    expect(
      container.querySelectorAll('.marketing-pricing-plan-card__badge')
    ).toHaveLength(0);
    for (const badge of ['Free forever', 'Self-serve']) {
      expect(screen.queryByText(badge)).not.toBeInTheDocument();
    }
    for (const card of container.querySelectorAll(
      '.marketing-pricing-plan-card'
    )) {
      expect(
        card.querySelector('.marketing-pricing-plan-card__header')
          ?.firstElementChild
      ).toHaveClass('marketing-pricing-plan-card__name');
    }
  });

  it.each([
    ['tier-cards-neutral', 'compact'],
    ['tier-cards-recommended', 'expanded'],
  ] as const)(
    'renders the %s %s cards with one CTA per plan and no axe violations',
    async (variant, mode) => {
      const { container } = render(
        <MarketingPricingPlans variant={variant} mode={mode} />
      );

      const plans = getVisibleMarketingPricingPlans();
      expect(container.querySelectorAll('article')).toHaveLength(plans.length);
      for (const plan of plans) {
        const card = screen.getByTestId(`marketing-pricing-plan-${plan.id}`);
        const cta = within(card).getByRole('link');
        expect(cta).toHaveAttribute('href', getMarketingPlanHref(plan.id));
        expect(card).toHaveAttribute(
          'data-recommended',
          variant === 'tier-cards-recommended' && plan.id === 'pro'
            ? 'true'
            : 'false'
        );
      }
      await expectNoA11yViolations(container);
    }
  );

  it('drops the cadence and feature rows a plan does not have', async () => {
    const { container } = render(
      <MarketingPricingPlans variant='tier-cards-neutral' mode='expanded' />
    );

    const enterprise = screen.getByTestId('marketing-pricing-plan-enterprise');
    expect(enterprise.querySelector('ul')).toBeNull();
    expect(
      enterprise.querySelector('.marketing-pricing-plan-card__price span')
    ).toBeNull();
    expect(
      screen
        .getByTestId('marketing-pricing-plan-pro')
        .querySelector('.marketing-pricing-plan-card__price span')
    ).toHaveTextContent('/mo');
    await expectNoA11yViolations(container);
  });

  it('moves contact-only plans out of the row into one roster line', async () => {
    const { container } = render(
      <MarketingPricingPlans
        mode='expanded'
        variant='tier-cards-recommended'
        contactPlans='line'
      />
    );

    expect(
      [...container.querySelectorAll('article')].map(card =>
        card.getAttribute('data-testid')
      )
    ).toEqual(['marketing-pricing-plan-free', 'marketing-pricing-plan-pro']);
    const roster = screen.getByTestId('marketing-pricing-roster-contact');
    expect(roster).toHaveTextContent('Managing a roster? Contact us.');
    expect(within(roster).getByRole('link')).toHaveAttribute(
      'href',
      getMarketingPlanHref('enterprise')
    );
    expect(container.querySelectorAll('[data-accent="true"]')).toHaveLength(1);
    await expectNoA11yViolations(container);
  });

  it('reaches every plan CTA by keyboard in card order', async () => {
    const user = userEvent.setup();
    render(<MarketingPricingPlans variant='tier-cards-recommended' />);

    const ctas = getVisibleMarketingPricingPlans().map(plan =>
      within(screen.getByTestId(`marketing-pricing-plan-${plan.id}`)).getByRole(
        'link'
      )
    );
    for (const cta of ctas) {
      await user.tab();
      expect(cta).toHaveFocus();
    }
  });

  it('keeps every plan and CTA inside a right-to-left document', async () => {
    const { container } = render(
      <div dir='rtl' lang='ar'>
        <MarketingPricingPlans variant='tier-cards-recommended' />
      </div>
    );

    expect(screen.getAllByRole('link')).toHaveLength(
      getVisibleMarketingPricingPlans().length
    );
    await expectNoA11yViolations(container);
  });
});
