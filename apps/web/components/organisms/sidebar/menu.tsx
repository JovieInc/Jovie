'use client';

import { Skeleton, Tooltip, TooltipContent, TooltipTrigger } from '@jovie/ui';
import { Slot } from '@radix-ui/react-slot';
import { cva } from 'class-variance-authority';
import React from 'react';
import { cn } from '@/lib/utils';
import { useSidebar } from './context';

export const SidebarMenu = React.forwardRef<
  HTMLUListElement,
  React.ComponentProps<'ul'>
>(({ className, ...props }, ref) => (
  <ul
    ref={ref}
    data-sidebar='menu'
    className={cn('flex w-full min-w-0 flex-col gap-px', className)}
    {...props}
  />
));
SidebarMenu.displayName = 'SidebarMenu';

export const SidebarMenuItem = React.forwardRef<
  HTMLLIElement,
  React.ComponentProps<'li'>
>(({ className, ...props }, ref) => (
  <li
    ref={ref}
    data-sidebar='menu-item'
    className={cn('group/menu-item relative', className)}
    {...props}
  />
));
SidebarMenuItem.displayName = 'SidebarMenuItem';

const sidebarMenuButtonVariants = cva(
  [
    // Base layout — tighter and calmer so the rail reads as one system.
    // Borderless nav-row chrome (#13217): no resting/hover/active borders.
    'peer/menu-button flex w-full items-center gap-(--app-shell-sidebar-icon-gap) overflow-hidden rounded-xl px-(--app-shell-sidebar-inset) text-left text-xs leading-[1.15] tracking-normal outline-none',
    // Font weight 500 — Linear's --font-weight-medium for sidebar nav
    '[font-weight:var(--font-weight-nav)]',
    // Transitions — Linear: instant for background, colors
    'transition-[background-color,color,box-shadow] duration-fast ease-interactive',
    // Default text color — token-driven contrast, no extra opacity dampening
    'text-sidebar-item-foreground',
    // Use the sidebar surface token directly so hover matches other rail controls.
    'hover:bg-sidebar-accent hover:text-sidebar-item-foreground',
    // Active state — filled background only, no border/inset ring
    'data-[active=true]:bg-[color-mix(in_oklab,var(--color-sidebar-accent-active)_88%,var(--app-shell-content-surface))] data-[active=true]:text-sidebar-item-foreground',
    // Focus state - subtle bg plus tokenized keyboard ring
    'focus-visible:bg-sidebar-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring/35',
    // Disabled state
    'disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50',
    // Menu action spacing
    'group-has-[[data-sidebar=menu-action]]/menu-item:pr-8 group-has-[[data-sidebar=menu-actions]]/menu-item:pr-14',
    // The open contextual index places icons beside its list. The label
    // collapses underneath it.
    'group-data-[sidebar-contextual-rail=true]:!h-7 group-data-[sidebar-contextual-rail=true]:!px-0 group-data-[sidebar-contextual-rail=true]:justify-center group-data-[sidebar-contextual-rail=true]:gap-0',
    // Rail-motion staged label exit (JOV-4522): the label stays mounted and
    // collapses on max-width + opacity + 6px drift in lockstep with the rail
    // allocation, so text never pops to display:none at frame one. Non-label
    // spans still leave the layout instantly.
    '[&>span:is(:last-child,[data-rail-label])]:truncate [&>span:is(:last-child,[data-rail-label])]:max-w-full [&>span:is(:last-child,[data-rail-label])]:overflow-hidden [&>span:is(:last-child,[data-rail-label])]:whitespace-nowrap [&>span:is(:last-child,[data-rail-label])]:transition-[max-width,opacity,transform] [&>span:is(:last-child,[data-rail-label])]:duration-cinematic [&>span:is(:last-child,[data-rail-label])]:ease-cinematic [&>span:is(:last-child,[data-rail-label])]:motion-reduce:transition-none',
    'group-data-[sidebar-contextual-rail=true]:[&>span:is(:last-child,[data-rail-label])]:max-w-0 group-data-[sidebar-contextual-rail=true]:[&>span:is(:last-child,[data-rail-label])]:opacity-0 group-data-[sidebar-contextual-rail=true]:[&>span:is(:last-child,[data-rail-label])]:-translate-x-1.5 group-data-[sidebar-contextual-rail=true]:[&>span:is(:last-child,[data-rail-label])]:pointer-events-none group-data-[sidebar-contextual-rail=true]:[&>span:not(.sr-only):not(:last-child):not([data-rail-label])]:hidden',
    // Icon styling — the shared 16px sidebar icon token.
    '[&>[data-sidebar-icon]]:flex [&>[data-sidebar-icon]]:size-(--app-shell-sidebar-icon-size) [&>[data-sidebar-icon]]:shrink-0 [&>[data-sidebar-icon]]:items-center [&>[data-sidebar-icon]]:justify-center',
    // Icon color snaps instantly with the row (no transition — Linear: instant for icon colors)
    '[&>svg]:size-(--app-shell-sidebar-icon-size) [&>svg]:shrink-0 [&>svg]:text-sidebar-item-icon',
    '[&_[data-sidebar-icon]_svg]:text-sidebar-item-icon',
    'hover:[&>svg]:text-sidebar-item-foreground',
    'hover:[&_[data-sidebar-icon]_svg]:text-sidebar-item-foreground',
    'data-[active=true]:[&>svg]:text-sidebar-item-foreground',
    'data-[active=true]:[&_[data-sidebar-icon]_svg]:text-sidebar-item-foreground',
  ].join(' '),
  {
    variants: {
      variant: {
        default: '',
        outline:
          'bg-sidebar-background border border-sidebar-border hover:border-sidebar-accent',
      },
      size: {
        default: 'h-(--app-shell-sidebar-row-height)',
        sm: 'h-6 text-xs',
        lg: 'h-8 group-data-[sidebar-contextual-rail=true]:!size-8',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

type SidebarMenuButtonVariant = 'default' | 'outline';
type SidebarMenuButtonSize = 'default' | 'sm' | 'lg';

const SidebarMenuButtonInner = React.forwardRef<
  HTMLButtonElement,
  React.ComponentProps<'button'> & {
    asChild?: boolean;
    isActive?: boolean;
    tooltip?: string | React.ComponentProps<typeof TooltipContent>;
    variant?: SidebarMenuButtonVariant;
    size?: SidebarMenuButtonSize;
  }
>(
  (
    {
      asChild = false,
      isActive = false,
      variant = 'default',
      size = 'default',
      tooltip,
      className,
      ...props
    },
    ref
  ) => {
    const Comp = asChild ? Slot : 'button';
    const { isMobile } = useSidebar();

    const button = (
      <Comp
        ref={ref}
        data-sidebar='menu-button'
        data-size={size}
        data-active={isActive}
        className={cn(sidebarMenuButtonVariants({ variant, size }), className)}
        type={asChild ? undefined : 'button'}
        {...props}
      />
    );

    if (!tooltip) {
      return button;
    }

    // Handle both string tooltips and custom tooltip content with children
    // Don't wrap custom children in <span> to preserve flex layout for Kbd components
    const tooltipContent =
      typeof tooltip === 'string' ? <span>{tooltip}</span> : tooltip.children;

    return (
      <Tooltip>
        <TooltipTrigger asChild>{button}</TooltipTrigger>
        <TooltipContent
          side='right'
          align='center'
          hidden={isMobile}
          className={
            typeof tooltip === 'string' ? undefined : 'flex items-center'
          }
        >
          {tooltipContent}
        </TooltipContent>
      </Tooltip>
    );
  }
);
SidebarMenuButtonInner.displayName = 'SidebarMenuButton';

// Wrap with React.memo to prevent unnecessary re-renders when props haven't changed
export const SidebarMenuButton = React.memo(SidebarMenuButtonInner);
SidebarMenuButton.displayName = 'SidebarMenuButton';

export const SidebarMenuActions = React.forwardRef<
  HTMLDivElement,
  React.ComponentProps<'div'> & {
    showOnHover?: boolean;
  }
>(({ className, showOnHover = false, ...props }, ref) => (
  <div
    ref={ref}
    data-sidebar='menu-actions'
    className={cn(
      'absolute right-1 top-1/2 -translate-y-1/2 flex items-center gap-1',
      'group-data-[sidebar-contextual-rail=true]:hidden',
      showOnHover &&
        'group-focus-within/menu-item:opacity-100 group-hover/menu-item:opacity-100 data-[state=open]:opacity-100 group-focus-within/menu-item:pointer-events-auto group-hover/menu-item:pointer-events-auto lg:pointer-events-none lg:opacity-0',
      className
    )}
    {...props}
  />
));
SidebarMenuActions.displayName = 'SidebarMenuActions';

export const SidebarMenuAction = React.forwardRef<
  HTMLButtonElement,
  React.ComponentProps<'button'> & {
    asChild?: boolean;
  }
>(({ className, asChild = false, ...props }, ref) => {
  const Comp = asChild ? Slot : 'button';

  return (
    <Comp
      ref={ref}
      data-sidebar='menu-action'
      className={cn(
        'relative flex aspect-square w-5 items-center justify-center rounded-md p-0 text-sidebar-item-icon outline-none transition-[background-color,color] duration-normal ease-interactive',
        'hover:text-sidebar-foreground hover:bg-sidebar-accent',
        'focus-visible:bg-sidebar-accent focus-visible:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring/35',
        '[&>svg]:size-3 [&>svg]:shrink-0',
        // Increases the hit area of the button on mobile.
        'after:absolute after:-inset-2 after:lg:hidden',
        'peer-data-[active=true]/menu-button:text-sidebar-item-foreground',
        className
      )}
      {...props}
    />
  );
});
SidebarMenuAction.displayName = 'SidebarMenuAction';

export const SidebarMenuBadge = React.forwardRef<
  HTMLDivElement,
  React.ComponentProps<'div'>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    data-sidebar='menu-badge'
    className={cn(
      'absolute right-2 top-1/2 flex h-5 min-w-5 -translate-y-1/2 items-center justify-center rounded-full border border-transparent bg-sidebar-accent/45 px-1.5 text-2xs font-medium tabular-nums text-sidebar-muted select-none pointer-events-none',
      'peer-hover/menu-button:text-sidebar-item-foreground peer-data-[active=true]/menu-button:text-sidebar-item-foreground',
      'peer-data-[size=sm]/menu-button:text-3xs',
      'peer-data-[size=default]/menu-button:text-2xs',
      'peer-data-[size=lg]/menu-button:text-xs',
      'group-data-[sidebar-contextual-rail=true]:hidden',
      className
    )}
    {...props}
  />
));
SidebarMenuBadge.displayName = 'SidebarMenuBadge';

export const SidebarMenuSkeleton = React.forwardRef<
  HTMLDivElement,
  React.ComponentProps<'div'> & {
    showIcon?: boolean;
  }
>(({ className, showIcon = false, ...props }, ref) => {
  // Random width between 50 to 90%.
  const width = React.useMemo(() => {
    return `${Math.floor(Math.random() * 40) + 50}%`; // NOSONAR (S2245) - Non-security use: UI skeleton loading width randomization
  }, []);

  return (
    <div
      ref={ref}
      data-sidebar='menu-skeleton'
      className={cn(
        'rounded-md h-7 flex gap-2 px-2 items-center transition-[padding,width] duration-normal ease-interactive',
        'group-data-[sidebar-contextual-rail=true]:px-0 group-data-[sidebar-contextual-rail=true]:justify-center',
        className
      )}
      {...props}
    >
      {showIcon && (
        <Skeleton
          className='size-3 rounded-md shrink-0'
          data-sidebar='menu-skeleton-icon'
        />
      )}
      <Skeleton
        className='h-4 flex-1 max-w-[--skeleton-width] transition-opacity duration-subtle group-data-[sidebar-contextual-rail=true]:hidden'
        data-sidebar='menu-skeleton-text'
        style={
          {
            '--skeleton-width': width,
          } as React.CSSProperties
        }
      />
    </div>
  );
});
SidebarMenuSkeleton.displayName = 'SidebarMenuSkeleton';

export const SidebarMenuSub = React.forwardRef<
  HTMLUListElement,
  React.ComponentProps<'ul'>
>(({ className, ...props }, ref) => (
  <ul
    ref={ref}
    data-sidebar='menu-sub'
    className={cn(
      'ml-4 flex min-w-0 flex-col gap-px border-l border-sidebar-border/60 pl-3 py-0.5',
      'group-data-[sidebar-contextual-rail=true]:hidden',
      className
    )}
    {...props}
  />
));
SidebarMenuSub.displayName = 'SidebarMenuSub';

export const SidebarMenuSubItem = React.forwardRef<
  HTMLLIElement,
  React.ComponentProps<'li'>
>(({ ...props }, ref) => <li ref={ref} {...props} />);
SidebarMenuSubItem.displayName = 'SidebarMenuSubItem';

export const SidebarMenuSubButton = React.forwardRef<
  HTMLAnchorElement,
  React.ComponentProps<'a'> & {
    asChild?: boolean;
    size?: 'sm' | 'md';
    isActive?: boolean;
  }
>(({ asChild = false, size = 'md', isActive, className, ...props }, ref) => {
  const Comp = asChild ? Slot : 'a';

  return (
    <Comp
      ref={ref}
      data-sidebar='menu-sub-button'
      data-size={size}
      data-active={isActive}
      className={cn(
        'flex min-h-(--app-shell-sidebar-row-height) min-w-0 items-center gap-(--app-shell-sidebar-icon-gap) overflow-hidden rounded-full px-(--app-shell-sidebar-inset) text-app leading-[1.15] text-sidebar-item-foreground outline-none transition-[background-color,color,box-shadow] duration-normal ease-interactive [font-weight:var(--font-weight-nav)]',
        'hover:bg-sidebar-accent hover:text-sidebar-item-foreground',
        'focus-visible:bg-sidebar-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring/35',
        'active:bg-sidebar-accent active:text-sidebar-item-foreground',
        'disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50',
        '[&>span:last-child]:truncate [&>svg]:size-(--app-shell-sidebar-icon-size) [&>svg]:shrink-0 [&>svg]:text-sidebar-item-icon [&>svg]:transition-colors',
        'data-[active=true]:bg-sidebar-accent-active data-[active=true]:text-sidebar-item-foreground',
        'data-[active=true]:[&>svg]:text-sidebar-item-foreground hover:[&>svg]:text-sidebar-item-foreground',
        size === 'sm' && 'min-h-6 text-xs',
        'group-data-[sidebar-contextual-rail=true]:hidden',
        className
      )}
      {...props}
    />
  );
});
SidebarMenuSubButton.displayName = 'SidebarMenuSubButton';
