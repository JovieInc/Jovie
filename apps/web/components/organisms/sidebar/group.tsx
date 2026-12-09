'use client';

// @coverage-via apps/web/tests/unit/sidebar-row-alignment.test.tsx
import { Slot } from '@radix-ui/react-slot';
import React from 'react';
import { SIDEBAR_ENTRY_LABEL_INSET_CLASS } from '@/components/shell/sidebar-optical';
import { cn } from '@/lib/utils';

export const SidebarGroup = React.forwardRef<
  HTMLDivElement,
  React.ComponentProps<'div'>
>(({ className, ...props }, ref) => {
  return (
    <div
      ref={ref}
      data-sidebar='group'
      className={cn(
        'relative flex w-full min-w-0 flex-col py-0.5 transition-[padding] duration-normal ease-interactive',
        'group-data-[collapsible=icon]:px-0',
        className
      )}
      {...props}
    />
  );
});
SidebarGroup.displayName = 'SidebarGroup';

export const SidebarGroupLabel = React.forwardRef<
  HTMLDivElement,
  React.ComponentProps<'div'> & { asChild?: boolean }
>(({ className, asChild = false, ...props }, ref) => {
  const Comp = asChild ? Slot : 'div';

  return (
    <Comp
      ref={ref}
      data-sidebar='group-label'
      data-seam=''
      className={cn(
        'flex h-(--app-shell-sidebar-row-height) shrink-0 items-center rounded-full text-xs font-caption tracking-normal text-sidebar-muted outline-none transition-[background-color,color,opacity,margin] duration-slow ease-interactive motion-reduce:transition-none focus-visible:bg-sidebar-accent focus-visible:ring-1 focus-visible:ring-ring/35 [&>svg]:size-(--app-shell-sidebar-icon-size) [&>svg]:shrink-0',
        SIDEBAR_ENTRY_LABEL_INSET_CLASS,
        'group-data-[collapsible=icon]:-mt-(--app-shell-sidebar-row-height) group-data-[collapsible=icon]:opacity-0',
        className
      )}
      {...props}
    />
  );
});
SidebarGroupLabel.displayName = 'SidebarGroupLabel';

export const SidebarGroupAction = React.forwardRef<
  HTMLButtonElement,
  React.ComponentProps<'button'> & { asChild?: boolean }
>(({ className, asChild = false, ...props }, ref) => {
  const Comp = asChild ? Slot : 'button';

  return (
    <Comp
      ref={ref}
      data-sidebar='group-action'
      className={cn(
        'absolute right-2 top-2 flex aspect-square w-4 items-center justify-center rounded-md p-0 text-sidebar-item-icon outline-none transition-[background-color,color] duration-normal ease-interactive hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:bg-sidebar-accent focus-visible:ring-1 focus-visible:ring-ring/35 [&>svg]:h-4 [&>svg]:w-4 [&>svg]:shrink-0',
        // Increases the hit area of the button on mobile.
        'after:absolute after:-inset-2 after:lg:hidden',
        'group-data-[collapsible=icon]:hidden',
        className
      )}
      {...props}
    />
  );
});
SidebarGroupAction.displayName = 'SidebarGroupAction';

export const SidebarGroupContent = React.forwardRef<
  HTMLDivElement,
  React.ComponentProps<'div'>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    data-sidebar='group-content'
    className={cn('w-full text-app', className)}
    {...props}
  />
));
SidebarGroupContent.displayName = 'SidebarGroupContent';
