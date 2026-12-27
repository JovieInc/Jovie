import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ClaimStatusLink } from './ClaimStatusLink';

it.each([
  ['proof_needed', 'Confirm it’s you'],
  ['more_proof_needed', 'We need a new line'],
  ['being_checked', 'Checking it’s you'],
  ['not_confirmed', 'We couldn’t confirm it'],
] as const)('%s links to the claim page as "%s"', async (stage, name) => {
  const { container } = render(<ClaimStatusLink stage={stage} />);
  expect(screen.getByRole('link', { name: new RegExp(name) })).toHaveAttribute(
    'href',
    '/claim?state=status'
  );
  await expectNoA11yViolations(container);
});

it('dismisses only the confirmed profile across visits', async () => {
  const card = <ClaimStatusLink stage='approved' handle='mid' profileId='p1' />;
  const view = render(card);
  expect(screen.getByText('jov.ie/mid')).toBeVisible();
  await userEvent.click(
    screen.getByRole('button', { name: 'Dismiss Confirmation' })
  );
  view.unmount();
  render(card);
  expect(screen.queryByRole('link')).toBeNull();
});
