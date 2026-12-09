import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { FeatureFlagsRetirement } from './FeatureFlagsRetirement';

it('shows when launch and core work can ship', () => {
  render(<FeatureFlagsRetirement />);
  expect(screen.getByText(/ship live or stay in draft/)).toBeInTheDocument();
  expect(screen.queryByRole('switch')).not.toBeInTheDocument();
});

it('has no a11y violations as a plain notice', async () => {
  const { container } = render(<FeatureFlagsRetirement />);
  await expectNoA11yViolations(container);
});
