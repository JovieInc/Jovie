import { render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import CheckoutCancelPage from './page';

const { exit, track, page } = vi.hoisted(() => ({
  exit: vi.fn(),
  track: vi.fn(),
  page: vi.fn(),
}));
vi.mock('./status', () => ({ checkoutExit: exit }));
vi.mock('@/lib/analytics', () => ({ track, page }));
vi.mock('@/components/molecules/UpgradeButton', () => ({
  UpgradeButton: ({ children }: { readonly children: string }) => (
    <button type='button'>{children}</button>
  ),
}));

beforeEach(() => {
  vi.clearAllMocks();
});

it.each(['paid', 'unknown'])(
  'offers billing instead of another payment when %s',
  async status => {
    exit.mockResolvedValue(status);
    render(
      await CheckoutCancelPage({
        searchParams: Promise.resolve({ attempt: 'attempt' }),
      })
    );
    expect(exit).toHaveBeenCalledWith('attempt');
    expect(
      screen.getByText(
        status === 'paid' ? 'Payment received' : /can’t confirm your payment/
      )
    ).toBeVisible();
    expect(screen.getByRole('link', { name: 'Check billing' })).toHaveAttribute(
      'href',
      '/billing'
    );
    expect(screen.queryByText('Try again')).not.toBeInTheDocument();
    expect(track).not.toHaveBeenCalled();
  }
);

it('offers retry and records cancellation only for expired unpaid checkout', async () => {
  exit.mockResolvedValue('expired');
  render(
    await CheckoutCancelPage({
      searchParams: Promise.resolve({ attempt: 'attempt' }),
    })
  );
  expect(screen.getByText(/weren’t charged/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Try again' })).toBeVisible();
  expect(track).toHaveBeenCalledWith('checkout_cancelled', expect.anything());
  expect(page).toHaveBeenCalledWith('checkout_cancel', expect.anything());
});
