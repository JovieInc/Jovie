import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ContextualUpgradePrompt } from './ContextualUpgradePrompt';

vi.mock('@/components/molecules/UpgradeButton', () => ({
  UpgradeButton: () => <button type='button'>Checkout</button>,
}));

const usePricingOptionsQuery = vi.hoisted(() => vi.fn());
vi.mock('@/lib/queries/usePricingOptionsQuery', () => ({
  usePricingOptionsQuery,
}));

it.each([
  'setup_needed',
  'unavailable',
  'allowance_exhausted',
  'approval_needed',
] as const)('does not offer checkout for %s', reason => {
  render(
    <ContextualUpgradePrompt
      capability='canAccessFutureReleases'
      label='Pre-release pages'
      work={{ empty: 'No upcoming releases to preview.' }}
      availability={{ reason, detail: 'This cannot be resolved by upgrading.' }}
      continuation={{
        label: 'Back to releases',
        detail: 'Your work is unchanged.',
      }}
    />
  );

  expect(screen.getByText('No upcoming releases to preview.')).toBeVisible();
  expect(
    screen.getByText('This cannot be resolved by upgrading.')
  ).toBeVisible();
  expect(
    screen.getByRole('button', { name: 'Back to releases' })
  ).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Checkout' })).toBeNull();
  expect(usePricingOptionsQuery).not.toHaveBeenCalled();
});
