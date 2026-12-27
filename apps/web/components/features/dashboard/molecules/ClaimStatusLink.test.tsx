import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ClaimStatusLink } from './ClaimStatusLink';

it.each([
  ['proof_needed', 'Confirm it’s you'],
  ['more_proof_needed', 'We need more proof'],
  ['being_checked', 'We’re checking your proof'],
  ['not_confirmed', 'We couldn’t confirm it’s you'],
] as const)('%s links to the claim page as "%s"', async (stage, name) => {
  const { container } = render(<ClaimStatusLink stage={stage} />);
  const link = screen.getByRole('link', { name });
  expect(link).toHaveClass(
    '-mx-2',
    'p-2',
    'rounded-(--app-shell-sidebar-floating-radius)'
  );
  expect(link).not.toHaveClass('border');
  expect(link).toHaveAttribute('href', '/claim?state=status');
  await expectNoA11yViolations(container);
});
