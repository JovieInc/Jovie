import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { PresenceLockAffordance } from './PresenceLockAffordance';

const { checkout } = vi.hoisted(() => ({ checkout: vi.fn() }));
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
  expect(checkout).toHaveBeenCalledWith(
    expect.objectContaining({ priceId: 'price_presence', source: 'in_app' }),
    expect.any(Object)
  );
  document.removeEventListener('click', rowClick);
  expect(rowClick).not.toHaveBeenCalled();
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
});

it('keeps the monitoring restriction explanation keyboard-reachable', async () => {
  const user = userEvent.setup();
  // Monitoring lock affordance follows the same 44px-mobile / 32px-desktop
  // contract.
  render(<PresenceLockAffordance />);
  const lockButton = screen.getAllByTestId('presence-lock')[0];
  expect(lockButton).toHaveClass('h-11', 'w-11', 'sm:h-8', 'sm:w-8');

  const lock = screen.getAllByTestId('presence-lock')[0];
  lock?.focus();
  const explanation = await screen.findByTestId('presence-lock-explanation');
  expect(explanation).toHaveTextContent(
    'Upgrade required to monitor this page.'
  );
  await user.keyboard('{Tab}');
  expect(
    await within(explanation).findByRole('button', { name: 'Upgrade' })
  ).toBeEnabled();
});

it('keeps the monitoring restriction explanation open after a click', async () => {
  const user = userEvent.setup();

  render(<PresenceLockAffordance />);
  const lock = screen.getAllByTestId('presence-lock')[0];
  expect(lock).toBeDefined();
  await user.click(lock as HTMLElement);

  expect(lock).toHaveAttribute('aria-expanded', 'true');
  const explanation = await screen.findByTestId('presence-lock-explanation');
  expect(explanation).toHaveTextContent(
    'Upgrade required to monitor this page.'
  );
  expect(
    await within(explanation).findByRole('button', { name: 'Upgrade' })
  ).toBeEnabled();

  await user.keyboard('{Escape}');
  expect(
    screen.queryByTestId('presence-lock-explanation')
  ).not.toBeInTheDocument();
});

it('clears an aborted pointer press before the next focus', async () => {
  render(<PresenceLockAffordance />);
  const lock = screen.getAllByTestId('presence-lock')[0] as HTMLElement;
  fireEvent.pointerDown(lock, { pointerId: 1, pointerType: 'mouse' });
  fireEvent.focus(lock);
  expect(lock).toHaveAttribute('aria-expanded', 'false');

  // Move out of the trigger and release elsewhere, then move focus away and
  // back. Pointerup on the outside target cannot clear the trigger's guard.
  fireEvent.pointerLeave(lock, { pointerId: 1, pointerType: 'mouse' });
  fireEvent.pointerUp(document.body, { pointerId: 1, pointerType: 'mouse' });
  fireEvent.blur(lock);
  fireEvent.focus(lock);

  const explanation = await screen.findByTestId('presence-lock-explanation');
  expect(explanation).toHaveTextContent(
    'Upgrade required to monitor this page.'
  );
  expect(lock).toHaveAttribute('aria-expanded', 'true');
});
