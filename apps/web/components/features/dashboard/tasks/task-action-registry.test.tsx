import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ContextMenuItemType } from '@/components/organisms/table';
import type { TaskView } from '@/lib/tasks/types';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { TaskRowActionMenu } from './TaskRowActionMenu';
import { buildTaskActionMenuItems } from './task-action-registry';

const task = {
  id: 'task-1',
  taskNumber: 24,
  title: 'Pitch the release',
  status: 'todo',
  priority: 'high',
  assigneeKind: 'human',
  releaseId: 'release-1',
  releaseTitle: 'Midnight Radio',
} as TaskView;

function itemIds(items: readonly ContextMenuItemType[]): string[] {
  return items.flatMap(item => ('id' in item ? [item.id] : []));
}

function renderActions(overrides: Partial<TaskView> = {}) {
  return buildTaskActionMenuItems({
    task: { ...task, ...overrides },
    handlers: {
      onOpenRelease: vi.fn(),
      onRequestDelete: vi.fn(),
      onPickDate: vi.fn(),
      onUpdateDue: vi.fn(),
      onUpdateAssignee: vi.fn(),
      onUpdateStatus: vi.fn(),
      onUpdatePriority: vi.fn(),
    },
  });
}
describe('task menus', () => {
  it('uses the same actions for the list, board and panel', () => {
    expect(itemIds(renderActions())).toEqual([
      'mark-done',
      'change-assignee',
      'due',
      'change-priority',
      'change-status',
      'open-release',
      'delete-task',
    ]);
    expect(itemIds(renderActions({ status: 'done', releaseId: null }))).toEqual(
      [
        'reopen',
        'change-assignee',
        'due',
        'change-priority',
        'change-status',
        'delete-task',
      ]
    );
  });
  it.each([
    [null, null, false, false],
    [new Date(0), new Date(), false, true],
    [new Date(2100, 0, 1), null, true, false],
  ] as const)(
    'only offers applicable dates %s %s',
    (releaseDate, dueAt, release, clear) => {
      const menu = renderActions({ releaseDate, dueAt });
      const due = menu[2];
      expect(due && 'items' in due && itemIds(due.items)).toEqual([
        'tomorrow',
        'next-week',
        ...(release ? ['release-day'] : []),
        'pick-date',
        ...(clear ? ['no-date'] : []),
      ]);
    }
  );
});

it('opens the task actions with the keyboard and runs the focused item', async () => {
  const user = userEvent.setup();
  const items = renderActions();
  const done = items[0];
  if (!done || !('onClick' in done))
    throw new Error('Expected completion action');
  const action = vi.spyOn(done, 'onClick');
  render(<TaskRowActionMenu items={items} />);
  await user.tab();
  await user.keyboard('{Enter}');
  const menu = await screen.findByRole('menu');
  await expectNoA11yViolations(menu);
  await user.keyboard('{Home}{Enter}');
  expect(action).toHaveBeenCalledOnce();
});
