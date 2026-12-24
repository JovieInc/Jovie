import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { ClaimStatusLink } from './ClaimStatusLink';

it.each([
  ['proof_needed', "Confirm it's you"],
  ['more_proof_needed', 'We need more proof'],
  ['being_checked', "We're checking your proof"],
  ['not_confirmed', "We couldn't confirm it's you"],
] as const)('%s links to the claim page as "%s"', (stage, name) => {
  render(<ClaimStatusLink stage={stage} />);
  expect(screen.getByRole('link', { name })).toHaveAttribute(
    'href',
    '/claim/status'
  );
});
