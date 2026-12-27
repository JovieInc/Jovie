import { TooltipProvider } from '@jovie/ui';
import { act, fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { expect, vi } from 'vitest';
import {
  SidebarContext,
  type SidebarContextValue,
} from '@/components/shell/SidebarContext';
import { HeaderActionsProvider } from '@/contexts/HeaderActionsContext';
import {
  ShellSidebarOverrideProvider,
  useShellContextualIndex,
} from '@/contexts/ShellSidebarOverrideContext';
import type { TaskView } from '@/lib/tasks/types';
import { mockTaskTwo } from './tasks-page-client-fixtures';

function ShellIndexProbe() {
  const index = useShellContextualIndex();
  const search = index?.search;
  return (
    <aside data-testid='shell-index'>
      {search ? (
        <input
          aria-label={search.label}
          value={search.value}
          onChange={event => search.onChange(event.target.value)}
          onKeyDown={search.onKeyDown}
        />
      ) : null}
      {index?.content}
    </aside>
  );
}

/** A shell host that shows whatever contextual index a page registers. */
export function ShellIndexHarness({
  sidebar,
  children,
}: {
  readonly sidebar: Pick<SidebarContextValue, 'state' | 'isMobile'>;
  readonly children: ReactNode;
}) {
  const value: SidebarContextValue = {
    ...sidebar,
    open: sidebar.state === 'open',
    isPreview: false,
    isFloating: false,
    setOpen: vi.fn(),
    openMobile: false,
    setOpenMobile: vi.fn(),
    toggleSidebar: vi.fn(),
  };
  return (
    <TooltipProvider>
      <SidebarContext.Provider value={value}>
        <ShellSidebarOverrideProvider>
          <HeaderActionsProvider>
            <ShellIndexProbe />
            {children}
          </HeaderActionsProvider>
        </ShellSidebarOverrideProvider>
      </SidebarContext.Provider>
    </TooltipProvider>
  );
}

export const created = {
  ...mockTaskTwo,
  id: 'new-task',
  title: 'Send the tour poster',
  position: 9999,
  releaseId: null,
};
export async function submitDraft(method: 'Enter' | 'Create') {
  vi.useRealTimers();
  fireEvent.click(screen.getByRole('button', { name: 'New Task' }));
  const input = screen.getByLabelText('New Task Name');
  fireEvent.change(input, { target: { value: created.title } });
  const user = userEvent.setup();
  if (method === 'Enter') await user.keyboard('{Enter}');
  else await user.click(screen.getByRole('button', { name: 'Create' }));
}

export const existingTasks = Array.from({ length: 11 }, (_, position) => ({
  ...mockTaskTwo,
  id: `existing-${position}`,
  position,
}));

export function queryTaskRow(taskId: string) {
  return screen.queryByTestId(`task-line-row-${taskId}`);
}

function revealTaskRow(task: TaskView) {
  if (queryTaskRow(task.id)) return;
  const doneToggle = screen.queryByRole('button', { name: /^\d+ Done$/ });
  if (doneToggle && doneToggle.getAttribute('aria-expanded') !== 'true') {
    fireEvent.click(doneToggle);
  }
}

export function openTask(task: TaskView = mockTaskTwo) {
  revealTaskRow(task);
  const row = queryTaskRow(task.id);
  if (!row) throw new Error(`Task row ${task.id} is not rendered`);
  const [button] = within(row).getAllByRole('button');
  if (!button) throw new Error(`Task row ${task.id} has no button`);
  act(() => {
    fireEvent.click(button);
  });
}

export function getRenderedTaskIds() {
  return screen
    .queryAllByTestId(/^task-line-row-/)
    .map(row => row.dataset.testid?.replace('task-line-row-', ''));
}

export function getRowMenuItems(task: TaskView) {
  revealTaskRow(task);
  const row = queryTaskRow(task.id);
  if (!row) return [];
  return within(row)
    .queryAllByRole('button')
    .filter(button => button.dataset.menuItemId)
    .map(button => ({
      id: button.dataset.menuItemId,
      label: button.textContent ?? '',
      destructive: button.dataset.destructive === 'true',
      onClick: () => fireEvent.click(button),
    }));
}

export async function checkWorkDraft(
  mount: () => void,
  create: ReturnType<typeof vi.fn>
) {
  vi.useRealTimers();
  const drafts = await import('@/lib/tasks/work-draft');
  const draft = { title: created.title, releaseId: 'release-1' };
  const consume = vi
    .spyOn(drafts, 'consumeWorkTask')
    .mockReturnValueOnce(draft);
  try {
    mount();
    expect(await screen.findByLabelText('New Task Name')).toHaveValue(
      draft.title
    );
    expect(create).not.toHaveBeenCalled();
    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Create' }));
    expect(create).toHaveBeenCalledExactlyOnceWith(draft);
  } finally {
    consume.mockRestore();
  }
}
