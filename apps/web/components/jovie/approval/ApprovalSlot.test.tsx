import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ApprovalSlot } from './ApprovalSlot';
import { decide } from './decisions';

vi.mock('@/app/app/(shell)/dashboard/DashboardDataContext', () => ({
  useOptionalDashboardData: () => ({ selectedProfile: { id: 'a' } }),
}));
vi.mock('./read-approvals', () => ({
  readApprovals: vi
    .fn()
    .mockResolvedValueOnce([
      { kind: 'task', id: '1', name: 'Review', detail: 'Ready', version: 1 },
    ])
    .mockResolvedValue([]),
}));
vi.mock('./decisions', () => ({
  decide: vi.fn(),
  suggestedLinks: async () => [],
}));
it('removes the verified decision from the active profile cache', async () => {
  const client = new QueryClient();
  const { container } = render(
    <QueryClientProvider client={client}>
      <ApprovalSlot>Ask</ApprovalSlot>
    </QueryClientProvider>
  );
  await screen.findByText('Review');
  await expectNoA11yViolations(container);
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  await user.click(screen.getByRole('button', { name: 'Approve Review' }));
  await act(() => vi.advanceTimersByTimeAsync(4000));
  vi.useRealTimers();
  expect(decide).toHaveBeenCalledWith(
    expect.objectContaining({ id: '1' }),
    'approve',
    ''
  );
  expect(await screen.findByText('Ask')).toBeVisible();
  expect(client.getQueryData(['composer-approvals', 'a'])).toEqual([]);
});
