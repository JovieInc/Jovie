'use client';

import * as ContextMenuPrimitive from '@radix-ui/react-context-menu';
import { Check, ChevronRight, Circle } from 'lucide-react';
import * as React from 'react';

import {
  CHECKBOX_RADIO_ITEM_BASE,
  CONTEXT_MENU_PLACEMENT,
  CONTEXT_TRANSFORM_ORIGIN,
  contextMenuContentClasses,
  MENU_ITEM_BASE,
  MENU_ITEM_DESTRUCTIVE,
  MENU_LABEL_BASE,
  MENU_SEPARATOR_BASE,
  MENU_SHORTCUT_BASE,
  OVERLAY_COLLISION_PADDING,
  OVERLAY_SIDE_OFFSET,
  subMenuContentClasses,
  submenuViewportFitStyle,
} from '../lib/dropdown-styles';
import { cn } from '../lib/utils';

const ContextMenu = ContextMenuPrimitive.Root;

const ContextMenuTrigger = ContextMenuPrimitive.Trigger;

const ContextMenuGroup = ContextMenuPrimitive.Group;

const ContextMenuPortal = ContextMenuPrimitive.Portal;

const ContextMenuSub = ContextMenuPrimitive.Sub;

const ContextMenuRadioGroup = ContextMenuPrimitive.RadioGroup;

const ContextMenuSubTrigger = React.forwardRef<
  React.ComponentRef<typeof ContextMenuPrimitive.SubTrigger>,
  React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.SubTrigger> & {
    inset?: boolean;
  }
>(({ className, inset, children, ...props }, ref) => (
  <ContextMenuPrimitive.SubTrigger
    ref={ref}
    className={cn(MENU_ITEM_BASE, inset && 'ps-10', className)}
    {...props}
  >
    {children}
    <ChevronRight className='ms-auto h-3.5 w-3.5 rtl:rotate-180' />
  </ContextMenuPrimitive.SubTrigger>
));
ContextMenuSubTrigger.displayName = ContextMenuPrimitive.SubTrigger.displayName;

const ContextMenuSubContent = React.forwardRef<
  React.ComponentRef<typeof ContextMenuPrimitive.SubContent>,
  React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.SubContent> & {
    portalProps?: React.ComponentPropsWithoutRef<
      typeof ContextMenuPrimitive.Portal
    >;
    disablePortal?: boolean;
  }
>(
  (
    {
      className,
      portalProps,
      disablePortal = false,
      sideOffset = OVERLAY_SIDE_OFFSET,
      collisionPadding = OVERLAY_COLLISION_PADDING,
      style,
      ...props
    },
    ref
  ) => {
    const content = (
      <ContextMenuPrimitive.SubContent
        ref={ref}
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        style={{ ...submenuViewportFitStyle('context-menu'), ...style }}
        className={cn(
          subMenuContentClasses,
          CONTEXT_TRANSFORM_ORIGIN,
          className
        )}
        {...props}
      />
    );

    if (disablePortal) {
      return content;
    }

    return (
      <ContextMenuPrimitive.Portal {...portalProps}>
        {content}
      </ContextMenuPrimitive.Portal>
    );
  }
);
ContextMenuSubContent.displayName = ContextMenuPrimitive.SubContent.displayName;

const ContextMenuContent = React.forwardRef<
  React.ComponentRef<typeof ContextMenuPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.Content> & {
    portalProps?: React.ComponentPropsWithoutRef<
      typeof ContextMenuPrimitive.Portal
    >;
    disablePortal?: boolean;
  }
>(
  (
    {
      className,
      collisionPadding = OVERLAY_COLLISION_PADDING,
      portalProps,
      disablePortal = false,
      ...props
    },
    ref
  ) => {
    const content = (
      <ContextMenuPrimitive.Content
        ref={ref}
        {...CONTEXT_MENU_PLACEMENT}
        collisionPadding={collisionPadding}
        className={cn(contextMenuContentClasses, className)}
        {...props}
      />
    );

    if (disablePortal) {
      return content;
    }

    return (
      <ContextMenuPrimitive.Portal {...portalProps}>
        {content}
      </ContextMenuPrimitive.Portal>
    );
  }
);
ContextMenuContent.displayName = ContextMenuPrimitive.Content.displayName;

const ContextMenuItem = React.forwardRef<
  React.ComponentRef<typeof ContextMenuPrimitive.Item>,
  React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.Item> & {
    inset?: boolean;
    variant?: 'default' | 'destructive';
  }
>(({ className, inset, variant, ...props }, ref) => (
  <ContextMenuPrimitive.Item
    ref={ref}
    className={cn(
      MENU_ITEM_BASE,
      inset && 'ps-10',
      variant === 'destructive' && MENU_ITEM_DESTRUCTIVE,
      className
    )}
    {...props}
  />
));
ContextMenuItem.displayName = ContextMenuPrimitive.Item.displayName;

const ContextMenuCheckboxItem = React.forwardRef<
  React.ComponentRef<typeof ContextMenuPrimitive.CheckboxItem>,
  React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.CheckboxItem>
>(({ className, children, checked, ...props }, ref) => (
  <ContextMenuPrimitive.CheckboxItem
    ref={ref}
    className={cn(CHECKBOX_RADIO_ITEM_BASE, className)}
    checked={checked}
    {...props}
  >
    <span className='absolute start-2 flex h-3 w-3 items-center justify-center'>
      <ContextMenuPrimitive.ItemIndicator>
        <Check className='h-3.5 w-3.5' />
      </ContextMenuPrimitive.ItemIndicator>
    </span>
    {children}
  </ContextMenuPrimitive.CheckboxItem>
));
ContextMenuCheckboxItem.displayName =
  ContextMenuPrimitive.CheckboxItem.displayName;

const ContextMenuRadioItem = React.forwardRef<
  React.ComponentRef<typeof ContextMenuPrimitive.RadioItem>,
  React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.RadioItem>
>(({ className, children, ...props }, ref) => (
  <ContextMenuPrimitive.RadioItem
    ref={ref}
    className={cn(CHECKBOX_RADIO_ITEM_BASE, className)}
    {...props}
  >
    <span className='absolute start-2 flex h-3 w-3 items-center justify-center'>
      <ContextMenuPrimitive.ItemIndicator>
        <Circle className='h-1.5 w-1.5 fill-current' />
      </ContextMenuPrimitive.ItemIndicator>
    </span>
    {children}
  </ContextMenuPrimitive.RadioItem>
));
ContextMenuRadioItem.displayName = ContextMenuPrimitive.RadioItem.displayName;

const ContextMenuLabel = React.forwardRef<
  React.ComponentRef<typeof ContextMenuPrimitive.Label>,
  React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.Label> & {
    inset?: boolean;
  }
>(({ className, inset, ...props }, ref) => (
  <ContextMenuPrimitive.Label
    ref={ref}
    className={cn(MENU_LABEL_BASE, inset && 'ps-10', className)}
    {...props}
  />
));
ContextMenuLabel.displayName = ContextMenuPrimitive.Label.displayName;

const ContextMenuSeparator = React.forwardRef<
  React.ComponentRef<typeof ContextMenuPrimitive.Separator>,
  React.ComponentPropsWithoutRef<typeof ContextMenuPrimitive.Separator>
>(({ className, ...props }, ref) => (
  <ContextMenuPrimitive.Separator
    ref={ref}
    className={cn(MENU_SEPARATOR_BASE, className)}
    {...props}
  />
));
ContextMenuSeparator.displayName = ContextMenuPrimitive.Separator.displayName;

const ContextMenuShortcut = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLSpanElement>) => {
  return <span className={cn(MENU_SHORTCUT_BASE, className)} {...props} />;
};
ContextMenuShortcut.displayName = 'ContextMenuShortcut';

export {
  ContextMenu,
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuPortal,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
};
