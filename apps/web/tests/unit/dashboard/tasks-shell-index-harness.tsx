import { TooltipProvider } from '@jovie/ui';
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

function ShellIndexProbe() {
  return (
    <aside data-testid='shell-index'>
      {useShellContextualIndex()?.content}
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
