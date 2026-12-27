import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ClaimStatusLink } from './ClaimStatusLink';

it.each([
  ['proof_needed', 'Confirm it’s you'],
  ['more_proof_needed', 'We need a new line'],
  ['being_checked', "We're checking it's you."],
  ['not_confirmed', "We couldn't confirm it's you."],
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

const refund = vi.hoisted(() => vi.fn());
vi.mock('@/app/claim/status/actions', () => ({ readOwnRefundAction: refund }));
it.each(['succeeded', 'pending', 'failed'] as const)(
  'shows only a paid and verified %s refund',
  async status => {
    refund.mockReset().mockResolvedValue(status);
    const view = render(
      <ClaimStatusLink stage='not_confirmed' profileId='p2' checkRefund />
    );
    expect(refund).not.toHaveBeenCalled();
    expect(screen.queryByText(/refund/i)).toBeNull();
    view.rerender(
      <ClaimStatusLink stage='not_confirmed' profileId='p2' paid checkRefund />
    );
    expect(
      await screen.findByText(
        status === 'succeeded'
          ? 'First month refunded.'
          : status === 'pending'
            ? 'Your refund is on its way.'
            : 'See what you can do'
      )
    ).toBeVisible();
    expect(refund).toHaveBeenCalledWith('p2');
  }
);
it('keeps free page checks separate from paid badge confirmations', () => {
  const view = render(<ClaimStatusLink stage='approved' handle='mid' badge />);
  expect(screen.getByText('Your page is public.')).toBeVisible();
  expect(screen.queryByText(/badge|pro\b/i)).toBeNull();
  view.rerender(<ClaimStatusLink stage='approved' handle='mid' badge paid />);
  expect(screen.getByText('Your badge is on.')).toBeVisible();
});
