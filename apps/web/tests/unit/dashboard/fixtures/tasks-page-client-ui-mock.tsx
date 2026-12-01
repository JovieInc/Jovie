import React from 'react';
import { vi } from 'vitest';

vi.mock('@jovie/ui', async () => {
  const actual = await vi.importActual<typeof import('@jovie/ui')>('@jovie/ui');

  return {
    ...actual,
    DropdownMenu: ({ children }: { children: React.ReactNode }) => (
      <>{children}</>
    ),
    DropdownMenuTrigger: ({ children }: { children: React.ReactNode }) => (
      <>{children}</>
    ),
    DropdownMenuContent: ({
      children,
      className,
      onCloseAutoFocus: _onCloseAutoFocus,
      sideOffset: _sideOffset,
      ...props
    }: React.HTMLAttributes<HTMLDivElement> & {
      className?: string;
      onCloseAutoFocus?: unknown;
      sideOffset?: unknown;
    }) => (
      <div role='menu' className={className} {...props}>
        {children}
      </div>
    ),
    DropdownMenuSub: ({ children }: { children: React.ReactNode }) => (
      <>{children}</>
    ),
    DropdownMenuSubTrigger: ({
      children,
      className,
      inset: _inset,
      ...props
    }: React.ButtonHTMLAttributes<HTMLButtonElement> & {
      className?: string;
      inset?: unknown;
    }) => (
      <button type='button' className={className} {...props}>
        {children}
      </button>
    ),
    DropdownMenuSubContent: ({
      children,
      className,
      sideOffset: _sideOffset,
      ...props
    }: React.HTMLAttributes<HTMLDivElement> & {
      className?: string;
      sideOffset?: unknown;
    }) => (
      <div role='menu' className={className} {...props}>
        {children}
      </div>
    ),
    DropdownMenuSeparator: (props: React.HTMLAttributes<HTMLHRElement>) => (
      <hr {...props} />
    ),
    DropdownMenuItem: ({
      children,
      className,
      onSelect,
      ...props
    }: React.ButtonHTMLAttributes<HTMLButtonElement> & {
      className?: string;
      onSelect?: () => void;
    }) => (
      <button type='button' className={className} onClick={onSelect} {...props}>
        {children}
      </button>
    ),
    Popover: ({
      children,
      open,
    }: {
      children: React.ReactNode;
      open?: boolean;
    }) => (
      <div data-popover-open={String(Boolean(open))}>
        {React.Children.map(children, child =>
          React.isValidElement(child) &&
          (child.type as { displayName?: string }).displayName ===
            'MockPopoverContent'
            ? open
              ? child
              : null
            : child
        )}
      </div>
    ),
    PopoverTrigger: ({ children }: { children: React.ReactNode }) => (
      <>{children}</>
    ),
    PopoverContent: Object.assign(
      ({
        children,
        className,
        sideOffset: _sideOffset,
        align: _align,
        ...props
      }: React.HTMLAttributes<HTMLDivElement> & {
        className?: string;
        sideOffset?: unknown;
        align?: unknown;
      }) => (
        <div role='dialog' className={className} {...props}>
          {children}
        </div>
      ),
      { displayName: 'MockPopoverContent' }
    ),
    TooltipShortcut: ({ children }: { children: React.ReactNode }) => children,
  };
});
