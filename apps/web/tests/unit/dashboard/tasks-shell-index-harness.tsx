import { TooltipProvider } from '@jovie/ui';
import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { vi } from 'vitest';
import {
  SidebarContext,
  type SidebarContextValue,
} from '@/components/shell/SidebarContext';
import { HeaderActionsProvider } from '@/contexts/HeaderActionsContext';
import {
  ShellSidebarOverrideProvider,
  useShellContextualIndex,
} from '@/contexts/ShellSidebarOverrideContext';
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
