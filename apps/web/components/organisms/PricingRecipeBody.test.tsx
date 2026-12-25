import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen, within } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import PricingPage from '@/app/(marketing)/pricing/page';
import { MarketingPricingPlans } from '@/components/features/pricing/MarketingPricingPlans';
import { getVisibleMarketingPricingPlans } from '@/data/marketingPricingPlans';
import { claims } from '@/lib/billing/offer';
import {
  ARTIST_VISIBILITY_OFFER_CONTRACT_ID,
  FORBIDDEN_PUBLIC_PRICING_PAGE_MARKERS,
  getPublicPriceClaim,
  PRO_SELF_SERVE_TRUTH,
} from '@/lib/billing/offer-truth';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { PricingRecipeBody } from './PricingRecipeBody';
import { PRICING_RECIPE_STORY_REQUEST_ACCESS_COPY } from './PricingRecipeBody.stories';

const proPlan = getVisibleMarketingPricingPlans().find(
  plan => plan.id === 'pro'
);
const expectedRequestAccessCopy = PRICING_RECIPE_STORY_REQUEST_ACCESS_COPY;
const PRICING_ROUTE_PLANS = `<MarketingPricingPlans
          mode='expanded'
          variant='tier-cards-recommended'
          contactPlans='line'
        />`;

/** Accented elements: the marked accent plus every primary (white) button. */
function countPricingAccents(root: Element): number {
  return (
    root.querySelectorAll('[data-accent="true"]').length +
    root.querySelectorAll(
      '[data-variant="primary"], .system-b-pricing-primary-link'
    ).length -
    root.querySelectorAll('[data-accent="true"] [data-variant="primary"]')
      .length
  );
}

describe('PricingRecipeBody', () => {
  it('renders the production pricing route with self-serve JSON-LD', () => {
    const { container } = render(<PricingPage />);

    expect(
      screen.getByTestId('marketing-pricing-plan-free')
    ).toBeInTheDocument();
    expect(
      screen.getByTestId('marketing-pricing-plan-pro')
    ).toBeInTheDocument();
    // Two cards; Enterprise is one quiet roster line, not an empty card.
    expect(container.querySelectorAll('article')).toHaveLength(2);
    expect(
      screen.queryByTestId('marketing-pricing-plan-enterprise')
    ).toBeNull();
    const roster = screen.getByTestId('marketing-pricing-roster-contact');
    expect(roster).toHaveTextContent('Managing a roster? Contact us.');
    expect(
      within(roster).getByRole('link', { name: 'Contact us.' })
    ).toHaveAttribute('href', getPublicPriceClaim('enterprise').ctaHref);
    expect(screen.queryByTestId('marketing-pricing-plan-max')).toBeNull();
    expect(screen.queryByText('Max')).toBeNull();
    expect(screen.queryByText('$149')).toBeNull();
    expect(screen.getByTestId('marketing-pricing-plan-pro')).toHaveTextContent(
      '$12'
    );
    expect(
      screen.getAllByRole('link', { name: 'Start Artist Presence, $12/mo' })[0]
    ).toHaveAttribute('href', '/start?plan=pro&interval=month');
    expect(
      container.querySelector(
        `[data-offer-contract="${ARTIST_VISIBILITY_OFFER_CONTRACT_ID}"]`
      )
    ).not.toBeNull();
    const pageText = container.textContent ?? '';
    for (const marker of FORBIDDEN_PUBLIC_PRICING_PAGE_MARKERS) {
      expect(pageText).not.toContain(marker);
    }
    expect(screen.queryByText('Automated follow-ups')).toBeNull();
    expect(screen.queryByText('Email campaigns')).toBeNull();

    const schemaScript = container.querySelector(
      'script[type="application/ld+json"]'
    );
    expect(schemaScript).not.toBeNull();
    const schema = JSON.parse(schemaScript?.textContent ?? '{}') as {
      mainEntity?: {
        itemListElement?: Array<{
          item?: { name?: string; offers?: { availability?: string } };
        }>;
      };
    };
    const items = schema.mainEntity?.itemListElement ?? [];
    expect(items.map(item => item.item?.name)).toEqual([
      'Jovie Free',
      'Jovie Artist Presence',
      'Jovie Enterprise',
    ]);
    expect(items[1]?.item?.offers?.availability).toBe(
      'https://schema.org/InStock'
    );
  });

  it('states the live trial inside the paid card, under the price', () => {
    const expected = claims([
      'trial.summary',
      'trial.no_card',
      'trial.ends_to_free',
    ]);
    expect(expected).toMatch(/14-day/);
    render(<PricingPage />);
    const proCard = screen.getByTestId('marketing-pricing-plan-pro');
    const trial = within(proCard).getByTestId('pricing-trial-note');
    expect(trial).toHaveTextContent(expected);
    expect(
      trial.previousElementSibling?.classList.contains(
        'marketing-pricing-plan-card__price'
      )
    ).toBe(true);
    expect(screen.getAllByTestId('pricing-trial-note')).toHaveLength(1);
  });

  it('keeps refund terms visible under the paid button, never as its first line', () => {
    render(<PricingPage />);
    const proCard = screen.getByTestId('marketing-pricing-plan-pro');
    const terms = proCard.querySelector('.marketing-pricing-plan-card__terms');
    expect(terms).toHaveTextContent(PRO_SELF_SERVE_TRUTH);
    expect(terms?.previousElementSibling).toBe(
      within(proCard).getByRole('link')
    );
    expect(
      proCard.querySelector('.marketing-pricing-plan-card__header')?.textContent
    ).not.toContain('No partial refunds.');
    expect(
      proCard.querySelector('.marketing-pricing-plan-card__features-lead')
    ).toHaveTextContent('Everything in Free, plus');
  });

  it('accents exactly one element on the page', () => {
    const { container } = render(<PricingPage />);
    expect(countPricingAccents(container)).toBe(1);
    const accent = container.querySelector('[data-accent="true"]');
    expect(accent).toBe(screen.getByTestId('marketing-pricing-plan-pro'));
    expect(
      within(screen.getByTestId('marketing-pricing-plan-free')).getByRole(
        'link'
      )
    ).toHaveAttribute('data-variant', 'ghost');
  });

  it('fails the one-accent check when a second element is accented', () => {
    const { container } = render(<PricingPage />);
    screen
      .getByTestId('marketing-pricing-plan-free')
      .setAttribute('data-accent', 'true');
    expect(countPricingAccents(container)).toBe(2);
  });

  it('renders the shipped pricing sections and exact injected production slots', async () => {
    const { container } = render(
      <PricingRecipeBody
        requestAccessCopy={expectedRequestAccessCopy}
        plans={<div data-testid='plans-slot'>Production plans</div>}
        comparisonChart={
          <div data-testid='comparison-slot'>Production comparison</div>
        }
        auditOffer={<div data-testid='audit-offer-slot'>Audit offer</div>}
      />
    );

    expect(
      screen.getByRole('heading', { level: 1, name: 'Pricing' })
    ).toBeVisible();
    expect(screen.getByTestId('marketing-section-hero')).toHaveAttribute(
      'data-marketing-variant',
      'centered-none'
    );
    expect(screen.queryByTestId('homepage-trust')).toBeNull();
    expect(
      screen.queryByRole('heading', {
        name: 'Public Jovie profile and audience capture',
      })
    ).toBeNull();
    expect(screen.getByTestId('plans-slot')).toBeVisible();
    const comparison = screen.getByRole('region', {
      name: 'Compare all features',
    });
    expect(within(comparison).getByTestId('comparison-slot')).toBeVisible();
    expect(
      within(comparison).getByText('What each plan includes.')
    ).toBeVisible();
    expect(screen.getByTestId('audit-offer-slot')).toBeVisible();
    expect(screen.getByText(expectedRequestAccessCopy)).toBeVisible();
    // The plan cards are the action: the hero carries only the title and one line.
    expect(
      within(screen.getByTestId('marketing-section-hero')).queryAllByRole(
        'link'
      )
    ).toHaveLength(0);
    expect(
      screen.getByRole('heading', { level: 2, name: 'Get started' })
    ).toBeVisible();
    const finalSection = screen.getByTestId('marketing-section-cta');
    expect(within(finalSection).getAllByRole('link')).toHaveLength(1);
    expect(
      within(finalSection).getByRole('link', {
        name: 'Start Artist Presence, $12/mo',
      })
    ).toHaveAttribute('href', '/start?plan=pro&interval=month');
    expect(screen.queryByRole('link', { name: 'Contact sales' })).toBeNull();
    expect(
      screen.queryByText('Public Jovie profile and audience capture.')
    ).toBeNull();
    await expectNoA11yViolations(container);
  });

  it('keeps long and right-to-left closing copy inside the closing section', async () => {
    const long =
      'Start free with a profile that stays yours, then upgrade whenever you are ready. This deliberately long closing line runs to several lines so the section can be checked for clean wrapping at every width.';
    const slots = {
      plans: <div>Production plans</div>,
      comparisonChart: <div>Production comparison</div>,
    };
    const { container, rerender } = render(
      <PricingRecipeBody requestAccessCopy={long} {...slots} />
    );
    const closing = screen.getByTestId('marketing-section-cta');
    expect(within(closing).getByText(long)).toBeVisible();
    expect(within(closing).getAllByRole('link')).toHaveLength(1);
    expect(screen.queryByTestId('audit-offer-slot')).toBeNull();
    await expectNoA11yViolations(container);

    rerender(
      <div dir='rtl'>
        <PricingRecipeBody
          requestAccessCopy='ابدأ مجانًا وانتقل إلى خطة أعلى متى شئت.'
          {...slots}
        />
      </div>
    );
    expect(
      screen.getByRole('heading', { level: 1, name: 'Pricing' })
    ).toBeVisible();
    expect(
      screen.getByText('ابدأ مجانًا وانتقل إلى خطة أعلى متى شئت.')
    ).toBeVisible();
    await expectNoA11yViolations(container);
  });

  it('keeps pricing and actions focal without the rejected particle or shader asset', () => {
    const { container } = render(<PricingPage />);

    expect(
      screen.getByTestId('marketing-section-hero').querySelector('img')
    ).toBeNull();
    expect(container.innerHTML).not.toContain('marketing-hero%2Fpricing.webp');
    expect(container.innerHTML).not.toContain('marketing-hero%2FnOcpy.webp');
    expect(
      screen.queryByRole('link', { name: 'Explore Jovie Profiles' })
    ).toBeNull();
    expect(screen.queryByRole('link', { name: /artist profiles/i })).toBeNull();
  });

  it('keeps the story closing copy derived from exact production plan data', () => {
    expect(PRICING_RECIPE_STORY_REQUEST_ACCESS_COPY).toBe(
      expectedRequestAccessCopy
    );
  });

  it('serializes the Pro plan, price, and access intent before hydration', () => {
    const markup = renderToStaticMarkup(
      <PricingRecipeBody
        requestAccessCopy={expectedRequestAccessCopy}
        plans={
          <MarketingPricingPlans
            mode='expanded'
            variant='tier-cards-recommended'
            contactPlans='line'
          />
        }
        comparisonChart={<div>Production comparison</div>}
      />
    );
    const document = new DOMParser().parseFromString(
      `<body>${markup}</body>`,
      'text/html'
    );
    const proCard = document.querySelector(
      '[data-testid="marketing-pricing-plan-pro"]'
    );

    expect(proPlan).toBeDefined();
    expect(proCard).not.toBeNull();
    expect(proCard?.textContent).toContain('Artist Presence');
    expect(proPlan?.price).toBeDefined();
    expect(proCard?.textContent).toContain(proPlan?.price ?? '');
    expect(proCard?.textContent).toContain('/mo');
    expect(proCard?.textContent).toContain(proPlan?.ctaLabel ?? '');
    expect(proCard?.querySelector('a')?.getAttribute('href')).toBe(
      '/start?plan=pro&interval=month'
    );
  });

  it('shares one route/story body and records shipped zero-proof omissions', () => {
    const routeSource = readFileSync(
      resolve(process.cwd(), 'app/(marketing)/pricing/page.tsx'),
      'utf8'
    );
    const storySource = readFileSync(
      resolve(
        process.cwd(),
        'components/organisms/PricingRecipeBody.stories.tsx'
      ),
      'utf8'
    );
    const bodySource = readFileSync(
      resolve(process.cwd(), 'components/organisms/PricingRecipeBody.tsx'),
      'utf8'
    );

    expect(routeSource).toContain('<PricingRecipeBody');
    expect(routeSource).toContain('safeJsonLdStringify(PRICING_SCHEMA)');
    expect(routeSource).toContain(PRICING_ROUTE_PLANS);
    expect(routeSource).toContain(
      'comparisonChart={<PricingComparisonChart />}'
    );
    expect(routeSource).not.toContain("headline='Pricing'");

    expect(storySource).toContain('component: PricingRecipeBody');
    expect(storySource).toContain("registryId: 'recipe.pricing'");
    expect(storySource).toContain(PRICING_ROUTE_PLANS);
    expect(storySource).toContain(
      'comparisonChart={<PricingComparisonChart />}'
    );

    expect(bodySource).not.toContain('FaqSection');
    expect(bodySource).not.toContain('SocialProof');
    expect(bodySource).not.toContain('LogoCloud');
    expect(storySource).toContain(
      "omissions: ['logo-cloud', 'social-proof', 'faq']"
    );
  });

  it('records true provenance for the recipe.pricing story sourceSha', () => {
    const storySource = readFileSync(
      resolve(
        process.cwd(),
        'components/organisms/PricingRecipeBody.stories.tsx'
      ),
      'utf8'
    );

    const match = storySource.match(/sourceSha: '([0-9a-f]{40})'/);
    expect(match).not.toBeNull();
    const sourceSha = match?.[1] as string;
    expect(sourceSha).toBe('00895196e53b823bb0311193b4af29f67b8849c1');
    expect(storySource).toContain(
      "source: 'apps/web/components/organisms/PricingRecipeBody.tsx'"
    );
  });
});
