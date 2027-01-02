import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { CHECKOUT_RECOVERY_COPY } from '@/app/billing/success/checkout-success-state';
import { evaluateActivationSurface } from '@/lib/canaries/m2-revenue-path';
import { PRO_PLAN_DISPLAY_NAME as PRO_NAME } from '@/lib/config/plan-prices';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { UpgradeConfirmation } from './UpgradeConfirmation';

vi.mock('next/link', () => ({
  default: ({
    prefetch,
    ...props
  }: ComponentProps<'a'> & { readonly prefetch?: boolean | null }) => (
    <a data-prefetch={String(prefetch ?? 'auto')} {...props} />
  ),
}));

const PREVIEW = <figure data-testid='preview'>Page</figure>;

describe('UpgradeConfirmation', () => {
  it('matches the unconfirmed marker in the actual React server HTML', () => {
    const successBody = renderToString(
      <UpgradeConfirmation
        kind='recovery'
        title={CHECKOUT_RECOVERY_COPY.title}
        subtitle={CHECKOUT_RECOVERY_COPY.subtitle}
      />
    );
    expect(successBody).toContain('couldn&#x27;t');
    const result = evaluateActivationSurface({
      successBody,
      successStatus: 200,
      sessionStatus: 401,
    });
    expect(result.ok).toBe(true);
    expect(result.evidence).toContain(CHECKOUT_RECOVERY_COPY.subtitle);
  });

  it('gives a signed-out buyer just one way back to the receipt', () => {
    const href = '/signin?redirect_url=%2Fbilling%2Fsuccess';
    render(
      <UpgradeConfirmation
        kind='recovery'
        title='Payment received'
        subtitle='Sign in to continue.'
        primary={{ label: 'Sign In', href }}
      />
    );
    expect(screen.getByRole('link')).toHaveAccessibleName('Sign In');
    expect(screen.getByRole('link')).toHaveAttribute('href', href);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('opens Jovie with the badge request and payment record', async () => {
    const onRequest = vi.fn();
    const { container } = render(
      <UpgradeConfirmation
        kind='success'
        title={`You're on ${PRO_NAME}`}
        subtitle='Get your badge next.'
        primary={{ label: 'Open Jovie', href: '/app' }}
        status='Payment confirmed.'
        verification={{
          label: 'Request Badge',
          disabled: false,
          onRequest,
        }}
        preview={PREVIEW}
      />
    );

    expect(screen.getByTestId('checkout-success-paid')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open Jovie' })).toHaveAttribute(
      'href',
      '/app'
    );
    expect(
      screen.getByRole('heading', { name: `You're on ${PRO_NAME}` })
    ).toBeInTheDocument();
    expect(screen.getByTestId('checkout-success-status')).toHaveTextContent(
      'Payment confirmed.'
    );
    expect(screen.getByTestId('preview')).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: 'Request Badge' })
    );
    expect(onRequest).toHaveBeenCalledOnce();
    await expectNoA11yViolations(container);
  });

  it('shows a busy spinner while confirming and keeps the page in place', () => {
    const { rerender } = render(
      <UpgradeConfirmation
        kind='pending'
        title='Confirming checkout'
        subtitle='Checking your payment.'
        preview={PREVIEW}
      />
    );
    expect(screen.getByTestId('checkout-success-pending')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveAccessibleName(
      'Confirming checkout'
    );
    expect(screen.getByTestId('preview')).toBeInTheDocument();
    // The payment goes on without this page, so there is always a way out.
    expect(screen.getAllByRole('link')).toHaveLength(1);

    const announcement = screen
      .getByRole('heading')
      .closest('[aria-live="polite"]');
    expect(announcement).toHaveAttribute('aria-atomic', 'true');
    rerender(
      <UpgradeConfirmation
        kind='success'
        title='Payment confirmed'
        subtitle='Your page is ready.'
        preview={PREVIEW}
      />
    );
    expect(announcement).toContainElement(
      screen.getByRole('heading', { name: 'Payment confirmed' })
    );
    expect(announcement).toContainElement(
      screen.getByText('Your page is ready.')
    );
    expect(
      screen.queryByText('Checking your payment.')
    ).not.toBeInTheDocument();
  });

  it('offers a way back into an open checkout and drops the page while recovering', () => {
    const onCheckAgain = vi.fn();
    render(
      <UpgradeConfirmation
        kind='recovery'
        title="Payment didn't go through"
        subtitle='Nothing was charged.'
        openCheckoutUrl='https://checkout.stripe.com/c/pay/cs_1'
        onCheckAgain={onCheckAgain}
        preview={PREVIEW}
      />
    );
    expect(screen.getByRole('link', { name: 'Try Again' })).toHaveAttribute(
      'href',
      'https://checkout.stripe.com/c/pay/cs_1'
    );
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getAllByRole('link')).toHaveLength(2);
    expect(screen.getByRole('link', { name: 'Contact Support' })).toBeVisible();
    expect(screen.queryByTestId('preview')).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('checkout-success-status')
    ).not.toBeInTheDocument();
  });

  it('keeps one primary action when only a fresh check is possible', async () => {
    const onCheckAgain = vi.fn();
    render(
      <UpgradeConfirmation
        kind='recovery'
        title="We couldn't check your payment yet"
        subtitle='We could not confirm this checkout.'
        secondary={{ label: 'Open Jovie', href: '/app' }}
        onCheckAgain={onCheckAgain}
      />
    );
    const check = screen.getByTestId('checkout-check-again');
    expect(check).toHaveAccessibleName('Check Again');
    expect(screen.getByRole('link', { name: 'Open Jovie' })).toHaveAttribute(
      'href',
      '/app'
    );
    expect(screen.queryByText('Try Again')).not.toBeInTheDocument();
    expect(check.tagName).toBe('BUTTON');
    expect(screen.queryByTestId('checkout-resume-open-session')).toBeNull();
    await userEvent.click(check);
    expect(onCheckAgain).toHaveBeenCalledOnce();
  });

  it('resumes the open Stripe checkout with a plain link to Stripe', () => {
    render(
      <UpgradeConfirmation
        kind='recovery'
        title="Payment didn't go through"
        subtitle='Nothing was charged.'
        openCheckoutUrl='https://checkout.stripe.com/c/pay/cs_2'
      />
    );
    const resume = screen.getByTestId('checkout-resume-open-session');
    expect(resume.tagName).toBe('A');
    expect(resume).toHaveAttribute(
      'href',
      'https://checkout.stripe.com/c/pay/cs_2'
    );
  });
});
