import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { PaySection } from './PaySection';

const toastError = vi.hoisted(() => vi.fn());
vi.mock('@/components/feedback', () => ({
  toast: { error: toastError, success: vi.fn() },
}));
vi.mock('@/lib/analytics', () => ({ track: vi.fn() }));
vi.mock('@/lib/error-tracking', () => ({ captureError: vi.fn() }));

describe('PaySection', () => {
  beforeEach(() => {
    toastError.mockClear();
    try {
      globalThis.localStorage.clear();
    } catch {}
  });

  it('says payments are unavailable with no method and has no axe violations', async () => {
    const { container } = render(<PaySection handle='artist' />);

    expect(
      screen.getByText('Payments are not available for this artist yet.')
    ).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('keeps the typed custom amount and focus through a rerender and blur', async () => {
    const user = userEvent.setup();
    const onStripePayment = vi.fn().mockResolvedValue(undefined);
    const { container, rerender } = render(
      <PaySection handle='artist' onStripePayment={onStripePayment} />
    );

    await user.click(screen.getByRole('button', { name: 'Custom Amount' }));
    const input = screen.getByRole('textbox', { name: 'Custom Amount' });
    expect(input).toHaveFocus();
    // HostDrawnInput marks the field so app chrome can style host-drawn padding.
    expect(input).toHaveAttribute('data-host-drawn', '');
    // The rounded container draws the focus ring, never the bare input.
    expect(input.closest('[data-component="composite-field"]')).toHaveAttribute(
      'data-shape',
      'pill'
    );
    await user.clear(input);
    await user.type(input, '25');
    rerender(<PaySection handle='artist' onStripePayment={onStripePayment} />);
    expect(input).toHaveValue('25');
    expect(input).toHaveFocus();
    await user.tab();
    expect(input).toHaveValue('25');
    await expectNoA11yViolations(container);
  });

  it.each(['20', '27'])(
    'hands Venmo the selected $%s with visit tracking',
    async amount => {
      const user = userEvent.setup();
      const open = vi.spyOn(globalThis, 'open').mockReturnValue(window);
      const handoff = vi.fn();
      try {
        render(
          <PaySection
            handle='artist'
            venmoLink='https://venmo.com/u/artist?source=profile'
            venmoUsername='artist'
            onVenmoPayment={handoff}
          />
        );
        if (amount === '20') {
          await user.click(
            screen.getByRole('button', { name: 'Select $20 payment amount' })
          );
        } else {
          await user.click(
            screen.getByRole('button', { name: 'Custom Amount' })
          );
          const input = screen.getByRole('textbox', { name: 'Custom Amount' });
          await user.clear(input);
          await user.type(input, amount);
        }
        await user.click(
          screen.getByRole('button', { name: 'Continue with Venmo' })
        );
        const url = new URL(String(open.mock.calls[0]?.[0]));
        expect(url.searchParams.get('amount')).toBe(amount);
        expect(url.searchParams.get('txn')).toBe('pay');
        expect(url.searchParams.get('source')).toBe('profile');
        expect(url.searchParams.get('utm_amount')).toBe(amount);
        expect(url.searchParams.get('utm_username')).toBe('artist');
        expect(handoff).toHaveBeenCalledWith(url.href);
      } finally {
        open.mockRestore();
      }
    }
  );

  it('asks for a valid custom amount before payment is possible', async () => {
    const user = userEvent.setup();
    render(
      <PaySection
        handle='artist'
        onStripePayment={vi.fn().mockResolvedValue(undefined)}
      />
    );

    await user.click(screen.getByRole('button', { name: 'Custom Amount' }));
    const input = screen.getByRole('textbox', { name: 'Custom Amount' });
    await user.clear(input);
    await user.type(input, '900');
    expect(
      screen.getByText('Enter an amount from $1 to $500.')
    ).toBeInTheDocument();
  });

  it('selects an amount and has no axe violations with amount options', async () => {
    const user = userEvent.setup();
    const { container } = render(
      <PaySection
        handle='artist'
        amounts={[5, 10, 20]}
        onStripePayment={vi.fn().mockResolvedValue(undefined)}
      />
    );

    const twenty = screen.getByRole('button', {
      name: 'Select $20 payment amount',
    });
    await user.click(twenty);
    expect(twenty).toHaveAttribute('aria-pressed', 'true');
    await expectNoA11yViolations(container);
  });
});
