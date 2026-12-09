import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { FeatureFlagsRetirement } from './FeatureFlagsRetirement';

it('shows when launch and core work can ship', () => {
  render(<FeatureFlagsRetirement />);
  expect(screen.getByText(/ship live or stay in draft/)).toBeInTheDocument();
  expect(screen.queryByRole('switch')).not.toBeInTheDocument();
});
