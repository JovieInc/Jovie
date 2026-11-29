'use client';

// @coverage-via apps/web/tests/unit/components/table/PageToolbar.test.tsx
import { Button, TooltipShortcut } from '@jovie/ui';
import { ACTION_BUTTON_PRESET } from '@jovie/ui/atoms/button-contract';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import type { ComponentProps, ReactNode } from 'react';
import {
  PAGE_TOOLBAR_ACTION_ACTIVE_CLASS,
  PAGE_TOOLBAR_ACTION_BUTTON_CLASS,
  PAGE_TOOLBAR_ACTION_ICON_ONLY_BUTTON_CLASS,
  PAGE_TOOLBAR_ICON_CLASS,
  PAGE_TOOLBAR_ICON_STROKE_WIDTH,
} from '@/components/molecules/page-toolbar-classes';
import { cn } from '@/lib/utils';
import { ActionBar } from './ActionBar';
import {
  PAGE_TOOLBAR_GROUP_CLASS,
  PageToolbarDivider,
} from './PageToolbarParts';

export {
  PAGE_TOOLBAR_ACTION_ACTIVE_CLASS,
  PAGE_TOOLBAR_ACTION_BUTTON_CLASS,
  PAGE_TOOLBAR_ACTION_ICON_ONLY_BUTTON_CLASS,
  PAGE_TOOLBAR_ICON_CLASS,
  PAGE_TOOLBAR_ICON_STROKE_WIDTH,
};

export const PAGE_TOOLBAR_CONTAINER_CLASS =
  'flex min-h-10 min-w-0 items-center gap-1.5 bg-transparent px-3 py-1.5';

export const PAGE_TOOLBAR_START_CLASS =
  'flex min-w-0 flex-1 items-center gap-1 overflow-x-auto p-0.5 -m-0.5 scroll-smooth [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden';

export const PAGE_TOOLBAR_END_CLASS =
  'ml-auto flex shrink-0 items-center justify-end gap-1';

export const PAGE_TOOLBAR_END_GROUP_CLASS =
  'flex shrink-0 items-center gap-1 overflow-x-auto overflow-y-hidden scroll-smooth [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden';

export const PAGE_TOOLBAR_META_TEXT_CLASS =
  'text-xs text-tertiary-token tabular-nums';

export const PAGE_TOOLBAR_TAB_BUTTON_CLASS =
  'inline-flex h-7 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-pill bg-transparent px-2.5 text-2xs font-caption font-[540] tracking-tight text-tertiary-token shadow-none transition-[background-color,color,box-shadow] duration-subtle hover:bg-surface-1 hover:text-primary-token focus-visible:bg-surface-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus/16 disabled:pointer-events-none disabled:opacity-50 [&_svg]:h-3.5 [&_svg]:w-3.5';

export const PAGE_TOOLBAR_TAB_ACTIVE_CLASS = 'bg-surface-1 text-primary-token';

export const PAGE_TOOLBAR_BACK_LINK_CLASS = cn(
  PAGE_TOOLBAR_ACTION_BUTTON_CLASS,
  'min-w-0 max-w-full gap-1.5 max-sm:w-7 max-sm:px-0'
);

export const PAGE_TOOLBAR_BACK_LINK_LABEL_CLASS =
  'min-w-0 truncate max-sm:sr-only';

export const TABLE_TOOLBAR_SHELL_CLASS =
  'flex h-10 min-h-10 min-w-0 items-center gap-2 overflow-x-auto overflow-y-hidden border-b border-(--app-shell-frame-seam) bg-(--app-shell-content-surface) px-3 py-2 scroll-smooth [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden';

export const TABLE_TOOLBAR_OVERLAY_CLASS = cn(
  'absolute inset-x-0 top-0 z-10',
  TABLE_TOOLBAR_SHELL_CLASS
);

export const TABLE_TOOLBAR_LEFT_CLASS = 'flex shrink-0 items-center gap-2';

export const TABLE_TOOLBAR_RIGHT_CLASS =
  'ml-auto flex shrink-0 items-center gap-2';

export const TABLE_TOOLBAR_MENU_BUTTON_CLASS = cn(
  PAGE_TOOLBAR_ACTION_BUTTON_CLASS,
  'min-w-22 justify-center text-secondary-token'
);

export const PAGE_TOOLBAR_MENU_TRIGGER_CLASS = cn(
  PAGE_TOOLBAR_ACTION_BUTTON_CLASS,
  'min-w-28 justify-between gap-1.5 rounded-full px-2.5 text-secondary-token'
);

export interface TableToolbarBulkAction {
  readonly label: string;
  readonly icon?: ReactNode;
  readonly onClick: () => void;
  readonly disabled?: boolean;
  readonly variant?: 'default' | 'destructive';
}

interface PageToolbarSlots {
  /** View tabs (PageToolbarTabButton). Leftmost group. */
  readonly tabs?: ReactNode;
  /** Filter button, applied PageToolbarFilterChip, quiet suggestions. */
  readonly filters?: ReactNode;
  /** Count or other meta text, after filters. */
  readonly meta?: ReactNode;
  /** Sort, columns/density and view switch. First group on the right. */
  readonly view?: ReactNode;
  /** Secondary actions, icon plus label or icon-only with a tooltip. */
  readonly actions?: ReactNode;
  /** The one PageToolbarPrimaryAction. Always last. */
  readonly primaryAction?: ReactNode;
}

interface PageToolbarProps extends PageToolbarSlots {
  /** Legacy free-form left side. New toolbars use the slots instead. */
  readonly start?: ReactNode;
  /** Legacy free-form right side. New toolbars use the slots instead. */
  readonly end?: ReactNode;
  readonly className?: string;
  readonly startClassName?: string;
  readonly endClassName?: string;
  readonly topDivider?: boolean;
  readonly 'data-testid'?: string;
}

function joinGroups(groups: readonly ReactNode[], side: string): ReactNode {
  const present = groups.filter(group => group != null && group !== false);
  if (present.length === 0) return null;
  return present.map((group, index) => (
    // Groups are positional and fixed per toolbar, so index keys are stable.
    // biome-ignore lint/suspicious/noArrayIndexKey: fixed slot order
    <span key={`${side}-${index}`} className='contents'>
      {index > 0 ? <PageToolbarDivider /> : null}
      <span className={PAGE_TOOLBAR_GROUP_CLASS}>{group}</span>
    </span>
  ));
}

export function PageToolbar({
  start: legacyStart,
  end: legacyEnd,
  tabs,
  filters,
  meta,
  view,
  actions,
  primaryAction,
  className,
  startClassName,
  endClassName,
  topDivider = false,
  'data-testid': testId,
}: PageToolbarProps) {
  const start = legacyStart ?? joinGroups([tabs, filters, meta], 'start');
  const slottedEnd = joinGroups([view, actions], 'end');
  const end =
    legacyEnd ??
    (slottedEnd || primaryAction ? (
      <>
        {slottedEnd}
        {primaryAction ? (
          <span className={cn(PAGE_TOOLBAR_GROUP_CLASS, slottedEnd && 'ml-1')}>
            {primaryAction}
          </span>
        ) : null}
      </>
    ) : null);
  return (
    <div
      data-testid={testId}
      data-top-divider={topDivider ? 'true' : undefined}
      className={cn(
        PAGE_TOOLBAR_CONTAINER_CLASS,
        topDivider && 'border-t border-subtle',
        className
      )}
    >
      <div className={cn(PAGE_TOOLBAR_START_CLASS, startClassName)}>
        {start}
      </div>
      {end ? (
        <ActionBar className={cn(PAGE_TOOLBAR_END_CLASS, endClassName)}>
          {end}
        </ActionBar>
      ) : null}
    </div>
  );
}

interface PageToolbarBackLinkProps {
  readonly href: string;
  readonly label: ReactNode;
  readonly ariaLabel?: string;
  readonly className?: string;
}

function getBackLinkAriaLabel(label: ReactNode, ariaLabel?: string): string {
  if (ariaLabel) return ariaLabel;
  return typeof label === 'string' ? `Back to ${label}` : 'Go back';
}

export function PageToolbarBackLink({
  href,
  label,
  ariaLabel,
  className,
}: PageToolbarBackLinkProps) {
  return (
    <Button
      asChild
      variant='ghost'
      size='sm'
      aria-label={getBackLinkAriaLabel(label, ariaLabel)}
      className={cn(PAGE_TOOLBAR_BACK_LINK_CLASS, className)}
    >
      <Link href={href}>
        <ArrowLeft
          className={PAGE_TOOLBAR_ICON_CLASS}
          strokeWidth={PAGE_TOOLBAR_ICON_STROKE_WIDTH}
          aria-hidden='true'
        />
        <span className={PAGE_TOOLBAR_BACK_LINK_LABEL_CLASS}>{label}</span>
      </Link>
    </Button>
  );
}

interface PageToolbarTabButtonProps {
  readonly id?: string;
  readonly label: ReactNode;
  readonly icon?: ReactNode;
  readonly active?: boolean;
  readonly onClick?: () => void;
  readonly onKeyDown?: ComponentProps<typeof Button>['onKeyDown'];
  readonly className?: string;
  readonly ariaPressed?: boolean;
  readonly ariaControls?: string;
  readonly role?: ComponentProps<typeof Button>['role'];
  readonly tabIndex?: number;
}

export function PageToolbarTabButton({
  id,
  label,
  icon,
  active = false,
  onClick,
  onKeyDown,
  className,
  ariaPressed,
  ariaControls,
  role,
  tabIndex,
}: PageToolbarTabButtonProps) {
  return (
    <Button
      id={id}
      type='button'
      variant='ghost'
      size='sm'
      role={role}
      tabIndex={tabIndex}
      onClick={onClick}
      onKeyDown={onKeyDown}
      className={cn(
        PAGE_TOOLBAR_TAB_BUTTON_CLASS,
        active && PAGE_TOOLBAR_TAB_ACTIVE_CLASS,
        className
      )}
      aria-controls={ariaControls}
      aria-pressed={role === 'tab' ? undefined : (ariaPressed ?? active)}
      aria-selected={role === 'tab' ? active : undefined}
    >
      {icon}
      <span>{label}</span>
    </Button>
  );
}

interface PageToolbarActionButtonProps
  extends Omit<
    ComponentProps<typeof Button>,
    'children' | 'variant' | 'size' | 'type' | 'aria-label' | 'aria-pressed'
  > {
  readonly label: ReactNode;
  readonly icon?: ReactNode;
  readonly active?: boolean;
  readonly ariaPressed?: boolean;
  readonly ariaLabel?: string;
  readonly iconOnly?: boolean;
  readonly tooltipLabel?: string;
  readonly tooltipShortcut?: string;
}

export function PageToolbarActionButton({
  label,
  icon,
  active = false,
  disabled = false,
  onClick,
  className,
  ariaPressed,
  ariaLabel,
  iconOnly = false,
  tooltipLabel,
  tooltipShortcut,
  ...buttonProps
}: PageToolbarActionButtonProps) {
  const button = (
    <Button
      type='button'
      variant='ghost'
      size={ACTION_BUTTON_PRESET.size}
      onClick={onClick}
      disabled={disabled}
      {...buttonProps}
      className={cn(
        PAGE_TOOLBAR_ACTION_BUTTON_CLASS,
        iconOnly && PAGE_TOOLBAR_ACTION_ICON_ONLY_BUTTON_CLASS,
        active && PAGE_TOOLBAR_ACTION_ACTIVE_CLASS,
        className
      )}
      aria-label={
        ariaLabel ??
        tooltipLabel ??
        (typeof label === 'string' ? label : undefined)
      }
      aria-pressed={ariaPressed ?? active}
    >
      {icon}
      <span className={cn(iconOnly && 'sr-only')}>{label}</span>
    </Button>
  );

  if (!tooltipLabel) return button;

  return (
    <TooltipShortcut
      label={tooltipLabel}
      shortcut={tooltipShortcut}
      side='bottom'
      contentVariant='compact'
    >
      {button}
    </TooltipShortcut>
  );
}
