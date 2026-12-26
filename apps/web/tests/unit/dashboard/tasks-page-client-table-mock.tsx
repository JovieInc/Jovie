import React from 'react';
import { vi } from 'vitest';

/**
 * Stand-in for `@/components/organisms/table` in TasksPageClient tests:
 * plain buttons and markers for the toolbar, rows and table primitives.
 */
export function createTasksTableMock(
  mockUnifiedTable: (props: Record<string, unknown>) => void
) {
  return {
    TableContextMenu: ({ children }: { children: React.ReactNode }) => children,
    PAGE_TOOLBAR_MENU_TRIGGER_CLASS: '',
    PAGE_TOOLBAR_ACTION_BUTTON_CLASS: '',
    PAGE_TOOLBAR_ACTION_ACTIVE_CLASS: '',
    PAGE_TOOLBAR_ACTION_ICON_ONLY_BUTTON_CLASS: '',
    PAGE_TOOLBAR_ICON_CLASS: '',
    PAGE_TOOLBAR_ICON_STROKE_WIDTH: 1.75,
    PageToolbarActionButton: ({
      label,
      onClick,
      ariaLabel,
      disabled,
      icon,
      iconOnly,
    }: {
      label: React.ReactNode;
      onClick?: () => void;
      ariaLabel?: string;
      disabled?: boolean;
      icon?: React.ReactNode;
      iconOnly?: boolean;
    }) => (
      <button
        type='button'
        onClick={onClick}
        aria-label={ariaLabel}
        disabled={disabled}
      >
        {icon}
        {iconOnly ? <span className='sr-only'>{label}</span> : label}
      </button>
    ),
    PageToolbar: ({
      start,
      end,
    }: {
      start: React.ReactNode;
      end?: React.ReactNode;
    }) => (
      <div>
        {start}
        {end}
      </div>
    ),
    ShellListRowButton: ({
      children,
      className,
      isSelected,
      type = 'button',
      ...props
    }: React.ButtonHTMLAttributes<HTMLButtonElement> & {
      isSelected?: boolean;
    }) => (
      <button
        type={type}
        data-shell-list-row='true'
        data-selected={isSelected ? 'true' : undefined}
        className={className}
        {...props}
      >
        {children}
      </button>
    ),
    ShellListRowFrame: ({
      children,
      className,
      isSelected,
      ...props
    }: React.HTMLAttributes<HTMLDivElement> & {
      isSelected?: boolean;
    }) => (
      <div
        data-shell-list-row='true'
        data-selected={isSelected ? 'true' : undefined}
        className={className}
        {...props}
      >
        {children}
      </div>
    ),
    TableEmptyState: ({
      heading,
      description,
      action,
      secondaryAction,
    }: {
      heading: string;
      description?: string;
      action?:
        | { label: string; onClick: () => void }
        | { label: string; href: string };
      secondaryAction?:
        | { label: string; onClick: () => void }
        | { label: string; href: string };
    }) => (
      <div>
        <p>{heading}</p>
        {description ? <p>{description}</p> : null}
        {action ? (
          'href' in action ? (
            <a href={action.href}>{action.label}</a>
          ) : (
            <button type='button' onClick={action.onClick}>
              {action.label}
            </button>
          )
        ) : null}
        {secondaryAction ? (
          'href' in secondaryAction ? (
            <a href={secondaryAction.href}>{secondaryAction.label}</a>
          ) : (
            <button type='button' onClick={secondaryAction.onClick}>
              {secondaryAction.label}
            </button>
          )
        ) : null}
      </div>
    ),
    UnifiedTable: (props: {
      minWidth?: string;
      containerClassName?: string;
      isLoading?: boolean;
    }) => {
      mockUnifiedTable(props);
      return (
        <div
          data-testid='tasks-table'
          data-min-width={props.minWidth ?? ''}
          data-container-class-name={props.containerClassName ?? ''}
          data-loading={props.isLoading ? 'true' : 'false'}
        />
      );
    },
    TableRowOverflowTrigger: ({
      ariaLabel = 'More actions',
      disabled,
      onClick,
      children,
      ...props
    }: React.ButtonHTMLAttributes<HTMLButtonElement> & {
      ariaLabel?: string;
      visibility?: string;
    }) => (
      <button
        type='button'
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={onClick}
        {...props}
      >
        {children}
      </button>
    ),
    TableRowActionBar: ({
      actions,
      overflowAriaLabel = 'More actions',
    }: {
      actions?: readonly {
        id: string;
        label: string;
        onClick?: () => void;
      }[];
      overflowAriaLabel?: string;
    }) => (
      <div data-testid='table-row-action-bar'>
        {(actions ?? []).map(action => (
          <button key={action.id} type='button' onClick={action.onClick}>
            {action.label}
          </button>
        ))}
        <button type='button' aria-label={overflowAriaLabel}>
          More
        </button>
      </div>
    ),
    ShellListRowDisclosureIcon: () => null,
    convertContextMenuItems: vi.fn(() => []),
  };
}
