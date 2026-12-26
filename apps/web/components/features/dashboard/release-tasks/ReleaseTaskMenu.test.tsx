import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import type { ReleaseTaskView } from '@/lib/release-tasks/types';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ReleaseTaskMenu } from './ReleaseTaskMenu';

const update = vi.fn();
vi.mock('@/lib/queries/useReleaseTaskMutations', () => ({
  useUpdateTaskMutation: () => ({ mutate: update }),
  useDeleteTaskMutation: () => ({ mutateAsync: vi.fn() }),
}));
it('reopens the selected release task', async () => {
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ReleaseTaskMenu
        task={
          {
            id: 'task',
            status: 'done',
            releaseId: 'release',
          } as ReleaseTaskView
        }
      >
        <button type='button'>Task</button>
      </ReleaseTaskMenu>
    </QueryClientProvider>
  );
  fireEvent.contextMenu(screen.getByRole('button'));
  await expectNoA11yViolations(await screen.findByRole('menu'));
  await user.click(await screen.findByRole('menuitem', { name: 'Reopen' }));
  expect(update).toHaveBeenCalledWith(
    { taskId: 'task', data: { status: 'backlog' } },
    expect.anything()
  );
});

it('keeps public showcase tasks read-only without a provider', () => {
  render(
    <ReleaseTaskMenu task={{ id: 'demo', status: 'todo' } as ReleaseTaskView}>
      <button type='button'>Demo task</button>
    </ReleaseTaskMenu>
  );
  fireEvent.contextMenu(screen.getByRole('button', { name: 'Demo task' }));
  expect(screen.queryByRole('menu')).toBeNull();
});
