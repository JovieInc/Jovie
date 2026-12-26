import { TooltipProvider } from '@jovie/ui';
import type { ReactNode } from 'react';
import { SidebarContext } from '@/components/shell/SidebarContext';
import {
  ShellSidebarOverrideProvider,
  useShellContextualIndex,
} from '@/contexts/ShellSidebarOverrideContext';
import { SIDEBAR_MODES } from '@/tests/helpers/sidebar-modes';

function Sidebar() {
  const index = useShellContextualIndex();
  return (
    <aside data-mode={index ? 'contextual' : 'labelled'}>
      {index?.content}
    </aside>
  );
}

export function DesktopShell({
  children,
  route,
}: {
  readonly children: ReactNode;
  readonly route: keyof typeof SIDEBAR_MODES;
}) {
  return (
    <SidebarContext.Provider
      value={{
        state: 'open',
        open: true,
        isMobile: false,
        isPreview: false,
        isFloating: false,
        openMobile: false,
        setOpen: () => {},
        setOpenMobile: () => {},
        toggleSidebar: () => {},
      }}
    >
      <ShellSidebarOverrideProvider>
        <TooltipProvider>
          <Sidebar />
        </TooltipProvider>
        <main data-expected-mode={SIDEBAR_MODES[route]}>{children}</main>
      </ShellSidebarOverrideProvider>
    </SidebarContext.Provider>
  );
}
