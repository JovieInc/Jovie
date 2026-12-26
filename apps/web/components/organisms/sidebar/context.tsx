'use client';

import { usePathname } from 'next/navigation';
import React from 'react';
import { SHELL_RAIL_PREVIEW_INTENT_MS } from '@/components/shell/rail-motion';
import {
  SidebarContext,
  type SidebarContextValue,
} from '@/components/shell/SidebarContext';
import { useRailMotionPhase } from '@/components/shell/useRailMotionPhase';
import { useRailPreview } from '@/components/shell/useRailPreview';
import { useRailToggleFocusContinuity } from '@/components/shell/useRailToggleFocusContinuity';
import { useBreakpointDown } from '@/hooks/useBreakpoint';
import { useSidebarCookieState } from '@/hooks/useSidebarCookieState';
import {
  SIDEBAR_KEYBOARD_SHORTCUT,
  useSidebarKeyboardShortcut,
} from '@/hooks/useSidebarKeyboardShortcut';
import { useIsElectronRuntime } from '@/lib/desktop/electron-runtime';
import { cn } from '@/lib/utils';

export {
  SidebarContext,
  type SidebarContextValue,
  useSidebar,
} from '@/components/shell/SidebarContext';

export const SidebarProvider = React.forwardRef<
  HTMLDivElement,
  React.ComponentProps<'div'> & {
    defaultOpen?: boolean;
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
  }
>(
  (
    {
      defaultOpen = true,
      open: openProp,
      onOpenChange: setOpenProp,
      className,
      style,
      children,
      ...props
    },
    ref
  ) => {
    const pathname = usePathname();
    const desktop = useIsElectronRuntime();
    const isMobile = useBreakpointDown(desktop ? 'md' : 'lg');
    const [openMobile, setOpenMobile] = React.useState(false);
    const { open, setOpen } = useSidebarCookieState({
      defaultOpen,
      open: openProp,
      onOpenChange: setOpenProp,
    });

    // Transient peek: hover (after intent dwell) or focus on the collapsed
    // rail floats the full menu over content. It never writes the pin bit.
    const { isPreview, isFloating, dismissPreview } = useRailPreview({
      side: 'left',
      pinned: open,
      enabled: !isMobile,
      resetKey: pathname,
      enterIntentMs: SHELL_RAIL_PREVIEW_INTENT_MS,
    });

    useRailToggleFocusContinuity('left', open);

    // A drawer dismissed by a desktop resize must not reappear on the next
    // resize into mobile or retain Radix's background interaction locks.
    React.useEffect(() => {
      if (!isMobile) setOpenMobile(false);
    }, [isMobile]);

    // Helper to toggle the sidebar.
    const toggleSidebar = React.useCallback(() => {
      dismissPreview();
      return isMobile ? setOpenMobile(open => !open) : setOpen(open => !open);
    }, [isMobile, setOpen, setOpenMobile, dismissPreview]);

    useSidebarKeyboardShortcut(toggleSidebar, SIDEBAR_KEYBOARD_SHORTCUT);

    // Peek reads as open for layout and labels, but only the pin (setOpen)
    // is persisted. The in-content toggle opts out of peek triggers so the
    // pointer never lands on a control the flyout is about to cover.
    const state = open || isPreview ? 'open' : 'closed';

    // Keep contextual navigation and the footer in their open layout until
    // the last visible frame. The pin bit still changes immediately.
    const railPhase = useRailMotionPhase(state === 'open');

    const contextValue = React.useMemo<SidebarContextValue>(
      () => ({
        state,
        railPhase,
        open,
        isPreview,
        isFloating,
        setOpen,
        isMobile,
        openMobile,
        setOpenMobile,
        toggleSidebar,
      }),
      [
        state,
        railPhase,
        open,
        isPreview,
        isFloating,
        setOpen,
        isMobile,
        openMobile,
        setOpenMobile,
        toggleSidebar,
      ]
    );

    return (
      <SidebarContext.Provider value={contextValue}>
        <div
          style={
            {
              '--sidebar-width': 'var(--app-shell-sidebar-width)',
              ...style,
            } as React.CSSProperties
          }
          className={cn(
            'group/sidebar-wrapper flex h-svh w-full overflow-x-hidden bg-base',
            className
          )}
          ref={ref}
          {...props}
        >
          {children}
        </div>
      </SidebarContext.Provider>
    );
  }
);
SidebarProvider.displayName = 'SidebarProvider';
