import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { BillingStatusData } from '@/lib/queries';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { renderWithQueryClient } from '@/tests/utils/test-utils';
import { CurrentPlanCard } from './CurrentPlanCard';

const billing: BillingStatusData = {
  isPro: true,
  plan: 'pro',
  hasStripeCustomer: true,
  stripeSubscriptionId: 'sub_123',
  stale: false,
  staleReason: null,
  trialStartedAt: null,
  trialEndsAt: null,
  trialNotificationsSent: 0,
};

describe('CurrentPlanCard', () => {
  it('shows the current plan and has no axe violations', async () => {
    const { container } = renderWithQueryClient(
      <CurrentPlanCard billingInfo={billing} defaultPriceId='price_123' />
    );

    const heading = screen.getByRole('heading', { level: 2 });
    expect(heading).toHaveTextContent(/Plan$/);
    expect(screen.getByText('Active')).toBeInTheDocument();
    // Fans' emails belong to the artist on every plan, so no plan sells them.
    expect(container).not.toHaveTextContent(/subscriber|export|download/i);
    await expectNoA11yViolations(container);
  });

  it('shows the trial end date without paid status', () => {
    renderWithQueryClient(
      <CurrentPlanCard
        billingInfo={{
          ...billing,
          plan: 'trial',
          isPro: false,
          stripeSubscriptionId: null,
          trialEndsAt: '2099-01-09T12:00:00Z',
        }}
        defaultPriceId='price_123'
      />
    );
    expect(screen.getByText('Trial')).toBeInTheDocument();
    expect(screen.getByText(/Your trial ends Jan 9/)).toBeInTheDocument();
    expect(screen.queryByText('Active')).not.toBeInTheDocument();
  });

  it('shows the limited plan without a paid subscription', async () => {
    const { container } = renderWithQueryClient(
      <CurrentPlanCard
        billingInfo={{
          ...billing,
          isPro: false,
          plan: null,
          hasStripeCustomer: false,
          stripeSubscriptionId: null,
        }}
        defaultPriceId={undefined}
      />
    );

    expect(screen.getByText('Limited')).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it.each([true, false])('names no release emails when isPro is %s', isPro => {
    const { container } = renderWithQueryClient(
      <CurrentPlanCard
        billingInfo={{ ...billing, isPro }}
        defaultPriceId='price_123'
      />
    );
    expect(container).toHaveTextContent(/release results/i);
    expect(container).not.toHaveTextContent(/subscriber|export|download/i);
    expect(container).not.toHaveTextContent(/release (emails|notifications)/i);
  });

  it('renders the upgrade path inside a query client', () => {
    renderWithQueryClient(
      <CurrentPlanCard
        billingInfo={{ ...billing, isPro: false }}
        defaultPriceId='price_123'
      />
    );
    expect(screen.getByRole('heading', { level: 2 })).toBeVisible();
  });
});

it('lets a reverse trial upgrade even with Pro access', () => {
  renderWithQueryClient(
    <CurrentPlanCard
      billingInfo={{
        ...billing,
        stripeSubscriptionId: null,
        trialEndsAt: '2099-01-01',
      }}
      defaultPriceId={undefined}
    />
  );
  expect(screen.getByRole('button', { name: /upgrade to/i })).toBeEnabled();
  expect(screen.getByText('Trial')).toBeInTheDocument();
  expect(screen.queryByText('Active')).not.toBeInTheDocument();
});
