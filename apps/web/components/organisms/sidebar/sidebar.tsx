'use client';

import { Sheet, SheetContent } from '@jovie/ui';
import React from 'react';
import { SHELL_RAIL_ALLOCATION } from '@/components/shell/rail-motion';
import { moveSidebarNavFocus } from '@/components/shell/sidebar-arrow-navigation';
import { useRailFocusReturn } from '@/components/shell/useRailFocusReturn';
import { cn } from '@/lib/utils';
import { useSidebar } from './context';

export const Sidebar = React.forwardRef<
  HTMLDivElement,
  React.ComponentProps<'div'> & {
    side?: 'left' | 'right';
    variant?: 'sidebar' | 'floating' | 'inset';
    collapsible?: 'offcanvas' | 'none';
  }
>(
  (
    {
      side = 'left',
      variant = 'sidebar',
      collapsible = 'offcanvas',
      className,
      children,
      ...props
    },
    ref
  ) => {
    const {
      isMobile,
      state,
      railPhase = state,
      openMobile,
      setOpenMobile,
      isPreview,
      isFloating,
      open: pinned,
    } = useSidebar();
    // Shared rail lifecycle: certification samples data-rail-phase to prove
    // opening/closing resolve toward the latest requested state (JOV-4522).
    const navRootRef = React.useRef<HTMLDivElement>(null);
    const hidden = railPhase === 'closed';
    useRailFocusReturn(navRootRef, hidden, 'left');
    // Native listener: arrow roaming is an accelerator on top of Tab order.
    React.useEffect(() => {
      const root = navRootRef.current;
      if (!root) return;
      const onKeyDown = (event: KeyboardEvent) => {
        if (moveSidebarNavFocus(root, event)) event.preventDefault();
      };
      root.addEventListener('keydown', onKeyDown);
      return () => root.removeEventListener('keydown', onKeyDown);
    }, []);

    if (collapsible === 'none') {
      return (
        <div
          className={cn(
            'flex h-full w-(--sidebar-width) flex-col bg-sidebar text-sidebar-foreground',
            className
          )}
          ref={ref}
          {...props}
        >
          {children}
        </div>
      );
    }

    // Always render Sheet to maintain consistent hook count (Radix UI uses internal hooks)
    // Control visibility via open prop instead of conditional rendering
    return (
      <>
        {/* Mobile Sheet - always in tree, visibility controlled by open prop */}
        <Sheet
          open={isMobile && openMobile}
          onOpenChange={setOpenMobile}
          {...props}
        >
          <SheetContent
            data-sidebar='sidebar'
            data-mobile='true'
            id={isMobile ? 'shell-left-rail' : undefined}
            className='w-(--sidebar-width) bg-sidebar p-0 text-sidebar-foreground'
            hideClose
            // Opening the phone drawer moves focus into it, onto the drawer
            // itself rather than its first control: auto-focusing the brand
            // switcher painted its focus fill as a stuck pill on every open.
            onOpenAutoFocus={event => {
              event.preventDefault();
              (event.currentTarget as HTMLElement | null)?.focus({
                preventScroll: true,
              });
            }}
            style={
              {
                '--sidebar-width': 'var(--app-shell-sidebar-width)',
              } as React.CSSProperties
            }
            side={side}
          >
            <div className='flex h-full w-full flex-col overflow-hidden'>
              {children}
            </div>
          </SheetContent>
        </Sheet>

        {/* Desktop Sidebar - always in tree so SSR and first client render match.
            `h-full` is load-bearing: the peer is not itself a flex child of the
            app-shell body (it sits inside app-shell-sidebar-mount), so without
            an explicit height the inner `h-full flex-col` collapses to content
            size and footer `mt-auto` has nothing to push against (JOV-3960). */}
        <div
          ref={ref}
          // Only the slot resizes. The column travels a full width even
          // during a peek, where the slot stays at zero.
          style={{ width: pinned ? 'var(--sidebar-width)' : 0 }}
          data-rail-preview-region='left'
          data-rail-preview={isPreview || undefined}
          data-rail-pinned={pinned}
          data-rail-floating={isFloating || undefined}
          className={cn(
            'group peer relative max-lg:hidden h-full min-h-0 min-w-0 shrink-0 overflow-x-clip text-sidebar-foreground lg:sticky lg:top-0 lg:z-10',
            SHELL_RAIL_ALLOCATION,
            isFloating && 'overflow-visible',
            hidden && 'invisible'
          )}
          id={!isMobile ? 'shell-left-rail' : undefined}
          data-state={state}
          data-rail-phase={railPhase}
          data-collapsible={state === 'closed' ? collapsible : ''}
          data-variant={variant}
          data-side={side}
          aria-hidden={isMobile || hidden || undefined}
          inert={isMobile || hidden || undefined}
        >
          <div
            className={cn(
              'h-full w-(--sidebar-width) overflow-hidden',
              state === 'closed' && 'opacity-90',
              isFloating
                ? 'absolute top-0 left-0 z-30 shadow-(--app-shell-drawer-shadow)'
                : 'relative',
              SHELL_RAIL_ALLOCATION,
              'group-data-[side=right]:rotate-180',
              variant === 'floating' && 'px-2 py-2',
              variant === 'inset' && 'px-2 py-0',
              className
            )}
            {...props}
            style={{
              ...props.style,
              transform:
                state === 'closed'
                  ? `translateX(${side === 'left' ? '-' : ''}100%)`
                  : 'translateX(0)',
            }}
          >
            <div
              data-sidebar='sidebar'
              ref={navRootRef}
              className='pointer-events-auto flex h-full w-full flex-col overflow-clip bg-sidebar transition-[background-color] duration-normal ease-interactive lg:rounded-(--app-shell-radius) lg:shadow-(--app-shell-sidebar-shadow) group-data-[variant=floating]:rounded-sidebar-floating group-data-[variant=floating]:border group-data-[variant=floating]:border-sidebar-border group-data-[variant=floating]:shadow group-data-[variant=inset]:border-r group-data-[variant=inset]:border-sidebar-border'
            >
              {children}
            </div>
          </div>
        </div>
      </>
    );
  }
);
Sidebar.displayName = 'Sidebar';
