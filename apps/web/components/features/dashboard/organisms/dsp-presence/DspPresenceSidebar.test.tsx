import { TooltipProvider } from '@jovie/ui';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { peopleRailFixture } from '@/tests/fixtures/people-rail-fixtures';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { DspPresenceSidebar } from './DspPresenceSidebar';

const actions = vi.hoisted(() => ({
  confirmMatch: vi.fn(),
  rejectMatch: vi.fn(),
  isRejecting: false,
  isConfirming: false,
}));
vi.mock('@/features/dashboard/organisms/dsp-matches/hooks', () => ({
  useDspMatchActions: () => actions,
}));
vi.mock('@/app/app/(shell)/dashboard/DashboardDataContext', () => ({
  useDashboardData: () => ({ selectedProfile: { id: 'fixture' } }),
}));
it('shows a measured zero and confirms a suggestion from the footer', async () => {
  const item = peopleRailFixture('new').match;
  const onClose = vi.fn();
  const user = userEvent.setup();
  const { container } = render(
    <TooltipProvider>
      <DspPresenceSidebar item={item} onClose={onClose} />
    </TooltipProvider>
  );
  await expectNoA11yViolations(container);
  expect(screen.getByText('0')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Confirm' }));
  expect(actions.confirmMatch).toHaveBeenCalledWith(item.matchId);
  await user.click(screen.getByRole('button', { name: 'More Actions' }));
  await user.click(await screen.findByText('Reject'));
  expect(actions.rejectMatch).toHaveBeenCalledWith(item.matchId);
});
it('requires explicit confirmation before disconnecting a linked match', async () => {
  const item = peopleRailFixture('full').match;
  const user = userEvent.setup();
  render(
    <TooltipProvider>
      <DspPresenceSidebar item={item} onClose={vi.fn()} />
    </TooltipProvider>
  );
  expect(screen.getByRole('link')).toHaveAttribute(
    'href',
    item.externalArtistUrl
  );
  await user.click(screen.getByRole('button', { name: 'More Actions' }));
  await user.click(await screen.findByText('Remove Platform'));
  expect(actions.rejectMatch).not.toHaveBeenCalledWith(
    item.matchId,
    'user_disconnected'
  );
  await user.click(await screen.findByRole('button', { name: 'Remove' }));
  expect(actions.rejectMatch).toHaveBeenCalledWith(
    item.matchId,
    'user_disconnected'
  );
});
