import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ARTIST_VISIBILITY_OFFER_CONTRACT_ID } from '@/lib/billing/offer-truth';
import {
  getPaidPlanAdditionNames,
  PUBLIC_PRICING_COMPARISON,
} from '@/lib/billing/public-pricing-features';
import {
  PLAN_PRICES,
  PRO_PLAN_DISPLAY_NAME as PRO_NAME,
} from '@/lib/config/plan-prices';
import { PRICING_COMPARISON } from '@/lib/entitlements/registry';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { PricingComparisonChart } from './PricingComparisonChart';

const COMPARISON = PUBLIC_PRICING_COMPARISON;
const PUBLIC_NAMES = new Set(
  COMPARISON.flatMap(category => category.features.map(f => f.name))
);
const PUBLIC_ROWS = COMPARISON.flatMap(category => category.features);

describe('PricingComparisonChart', () => {
  const scrollIntoView = Element.prototype.scrollIntoView;

  beforeAll(() => {
    Element.prototype.scrollIntoView = vi.fn();
  });

  afterAll(() => {
    Element.prototype.scrollIntoView = scrollIntoView;
  });

  it('renders every public registry row on desktop, by registry category', () => {
    render(<PricingComparisonChart />);
    const desktopTable = screen.getByRole('table', {
      name: 'Feature comparison by plan',
    });

    // Only certified rows are public (claims stay literally true).
    expect(PUBLIC_ROWS.length).toBeGreaterThan(0);
    expect(within(desktopTable).getAllByRole('rowheader')).toHaveLength(
      PUBLIC_ROWS.length
    );
    for (const feature of PUBLIC_ROWS) {
      expect(
        within(desktopTable).getByRole('rowheader', { name: feature.name })
      ).toBeInTheDocument();
    }
    for (const category of COMPARISON) {
      expect(
        within(desktopTable).getByText(category.category)
      ).toBeInTheDocument();
    }
  });

  it('keeps roadmap, Max-only and unproven registry rows off public pricing', () => {
    const { container } = render(<PricingComparisonChart />);
    const hidden = PRICING_COMPARISON.flatMap(
      category => category.features
    ).filter(feature => !PUBLIC_NAMES.has(feature.name));

    expect(hidden.length).toBeGreaterThan(0);
    for (const feature of hidden) {
      expect(screen.queryAllByText(feature.name)).toHaveLength(0);
    }
    expect(container.textContent).not.toMatch(/\bsoon\b/i);
    expect(container.textContent).not.toMatch(/\bfans?\b/i);
  });

  it('names the profile feature as a Jovie profile, not an artist profile', () => {
    const { container } = render(<PricingComparisonChart />);

    expect(
      screen.getAllByText('Public Jovie profile page').length
    ).toBeGreaterThan(0);
    expect(container.textContent).not.toMatch(/artist profile/i);
  });

  it('renders named comparison tables from monthly-only public offer truth', async () => {
    const user = userEvent.setup();
    const { container } = render(<PricingComparisonChart />);

    const desktopTable = screen.getByRole('table', {
      name: 'Feature comparison by plan',
    });
    const mobileTable = screen.getByRole('table', {
      name: 'Feature comparison for selected plan',
    });

    for (const table of [desktopTable, mobileTable]) {
      expect(
        within(table).getByRole('columnheader', { name: 'Feature' })
      ).toHaveAttribute('scope', 'col');
      for (const header of table.querySelectorAll('thead th')) {
        expect(header).toHaveAccessibleName();
        expect(header).toHaveClass('whitespace-nowrap');
        expect(header).not.toHaveAttribute('data-wrap', 'feature-label');
      }
      const longFeature = within(table).getByRole('rowheader', {
        name: 'Pre-release & countdown pages',
      });
      expect(longFeature).toHaveAttribute('scope', 'row');
      expect(longFeature).toHaveAttribute('data-wrap', 'feature-label');
      expect(longFeature.className).not.toMatch(
        /line-clamp|truncate|whitespace-nowrap/
      );
    }

    const feature = within(mobileTable).getByRole('rowheader', {
      name: 'Audience email capture',
    });
    expect(feature).toHaveAttribute('scope', 'row');
    expect(feature).toHaveAttribute('data-wrap', 'feature-label');
    expect(feature.className).not.toMatch(
      /line-clamp|truncate|whitespace-nowrap/
    );

    expect(within(desktopTable).getByText('Free')).toBeInTheDocument();
    expect(within(desktopTable).getByText(PRO_NAME)).toBeInTheDocument();
    expect(within(mobileTable).getByText(PRO_NAME)).toBeInTheDocument();
    const included = (plan: 'free' | 'pro') =>
      PUBLIC_ROWS.filter(feature => feature[plan] === true).length;
    expect(within(desktopTable).getAllByText('Included')).toHaveLength(
      included('free') + included('pro')
    );
    expect(within(mobileTable).getAllByText('Included')).toHaveLength(
      included('pro')
    );
    expect(desktopTable.querySelector('svg')).toBeNull();
    expect(mobileTable.querySelector('svg')).toBeNull();
    expect(
      screen.getByText('All limits subject to fair-use guardrails.')
    ).toBeInTheDocument();

    expect(
      screen.queryByRole('switch', { name: 'Toggle Annual Billing' })
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Save ~20%')).not.toBeInTheDocument();
    expect(
      within(desktopTable).getByText(`$${PLAN_PRICES.pro.monthly}`)
    ).toBeInTheDocument();
    expect(within(desktopTable).getByText('/mo')).toBeInTheDocument();
    expect(screen.queryByText('Max')).not.toBeInTheDocument();
    expect(screen.queryByText('$149')).not.toBeInTheDocument();
    expect(
      container.querySelector(
        `[data-offer-contract="${ARTIST_VISIBILITY_OFFER_CONTRACT_ID}"]`
      )
    ).not.toBeNull();
    expect(screen.queryByText('Automated follow-ups')).not.toBeInTheDocument();

    const selector = screen.getByRole('combobox', {
      name: 'Select Plan To Compare',
    });
    selector.focus();
    await user.keyboard('f');
    expect(selector).toHaveTextContent('Free');
    expect(within(mobileTable).getByText('Free')).toBeInTheDocument();
    expect(within(mobileTable).getByText('$0')).toBeInTheDocument();
    expect(
      within(mobileTable).getAllByText('Unlimited').length
    ).toBeGreaterThan(0);
    expect(within(mobileTable).queryByText('/mo')).not.toBeInTheDocument();

    await user.keyboard('{Enter}');
    const options = within(await screen.findByRole('listbox')).getAllByRole(
      'option'
    );
    expect(options.map(option => option.textContent)).toEqual([
      'Free - $0',
      `${PRO_NAME} - $${PLAN_PRICES.pro.monthly}/mo`,
    ]);
    await user.keyboard('{Escape}');
    expect(selector).toHaveFocus();
    expect(within(mobileTable).getByText('$0')).toBeInTheDocument();

    await user.keyboard('{Enter}');
    await waitFor(() =>
      expect(screen.getByRole('option', { name: /Free/ })).toHaveFocus()
    );
    await user.keyboard(PRO_NAME.charAt(0).toLowerCase());
    await waitFor(() =>
      expect(
        screen.getByRole('option', { name: new RegExp(PRO_NAME) })
      ).toHaveFocus()
    );
    await user.keyboard('{Enter}');
    expect(selector).toHaveTextContent(PRO_NAME);
    expect(within(mobileTable).getByText(PRO_NAME)).toBeInTheDocument();
    expect(
      within(mobileTable).getByText(`$${PLAN_PRICES.pro.monthly}`)
    ).toBeInTheDocument();
    expect(within(mobileTable).getByText('/mo')).toBeInTheDocument();
    expect(
      within(mobileTable).getAllByText('Unlimited').length
    ).toBeGreaterThan(0);
  });

  it('renders every paid-plan addition the pricing card lists', () => {
    render(<PricingComparisonChart />);
    for (const name of getPaidPlanAdditionNames()) {
      expect(screen.getAllByText(name).length).toBeGreaterThan(0);
    }
  });

  it('has no axe violations with Pro or Free picked for comparison', async () => {
    const user = userEvent.setup();
    const { container } = render(<PricingComparisonChart />);
    await expectNoA11yViolations(container);

    screen.getByRole('combobox', { name: 'Select Plan To Compare' }).focus();
    await user.keyboard('f');
    await expectNoA11yViolations(container);
  });

  it('has no axe violations in a right-to-left page', async () => {
    const { container } = render(
      <div dir='rtl'>
        <PricingComparisonChart />
      </div>
    );
    await expectNoA11yViolations(container);
  });
});
