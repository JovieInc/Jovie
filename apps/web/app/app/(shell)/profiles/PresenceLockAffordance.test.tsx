import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { PresenceLockAffordance } from './PresenceLockAffordance';

const { checkout, push } = vi.hoisted(() => ({
  checkout: vi.fn(),
  push: vi.fn(),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('@/lib/queries', () => ({
  useCheckoutMutation: () => ({
    mutate: checkout,
    reset: vi.fn(),
    isPending: false,
    error: null,
  }),
  usePricingOptionsQuery: () => ({
    data: {
      priceLock: null,
      options: [
        {
          priceId: 'price_presence',
          plan: 'pro',
          amount: 2000,
          currency: 'usd',
          interval: 'month',
          description: 'Jovie Pro',
        },
      ],
    },
    isPending: false,
    error: null,
  }),
}));
vi.mock('@/lib/analytics', () => ({
  track: vi.fn(),
  useFeatureFlag: () => true,
}));
it('starts the shared checkout from the lock popover without activating its row', () => {
  const rowClick = vi.fn();
  render(<PresenceLockAffordance />);
  document.addEventListener('click', rowClick);
  fireEvent.click(
    screen.getByRole('button', { name: 'Monitoring Restricted' })
  );
  fireEvent.click(screen.getByRole('button', { name: 'Upgrade' }));
  expect(push).toHaveBeenCalledWith(
    expect.stringContaining('/onboarding/checkout?source=intent')
  );
  expect(checkout).not.toHaveBeenCalled();
  document.removeEventListener('click', rowClick);
  expect(rowClick).not.toHaveBeenCalled();
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
});
