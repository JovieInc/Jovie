import { Button } from '@jovie/ui';
import { cn } from '@jovie/ui/lib/utils';
import type {
  ComponentPropsWithoutRef,
  ElementType,
  MouseEvent,
  ReactNode,
} from 'react';
import {
  APP_TABLE_CELL_ATTR,
  APP_TABLE_CELL_CONTENT_CLASSNAME,
  APP_TABLE_MEDIA_CLASSNAME,
  APP_TABLE_MEDIA_SIZE,
  APP_TABLE_META_TEXT_CLASSNAME,
  APP_TABLE_NUMERIC_CLASSNAME,
  APP_TABLE_TEXT_CLASSNAME,
  type AppTableMediaSize,
} from './app-table-row';

/** Layout-only Button chrome (no typography/radius restyles — shadcn/no-restyle). */
const COPY_BUTTON_LAYOUT_CLASSNAME = 'min-w-0 w-auto justify-start';

/**
 * Canonical inner host for every app table/list cell. Prefer this (or
 * `TABLE_CELL_CONTENT_CLASSNAME`, which aliases the same classes) over
 * ad-hoc `block` + baseline text wrappers — those sit media high against
 * title glyphs and fail the geometric alignment gate.
 */
export function AppTableCellContent({
  className,
  align = 'start',
  ...props
}: ComponentPropsWithoutRef<'div'> & {
  readonly align?: 'start' | 'center' | 'end';
}) {
  return (
    <div
      {...props}
      data-table-cell-content='stable'
      data-app-table-cell='content'
      className={cn(
        APP_TABLE_CELL_CONTENT_CLASSNAME,
        align === 'center' && 'justify-center',
        align === 'end' && 'justify-end',
        className
      )}
    />
  );
}

export function AppTableMediaCell({
  size = APP_TABLE_MEDIA_SIZE.dense,
  className,
  style,
  ...props
}: ComponentPropsWithoutRef<'div'> & {
  readonly size?: AppTableMediaSize;
}) {
  return (
    <div
      {...props}
      data-app-table-cell='media'
      className={cn(APP_TABLE_MEDIA_CLASSNAME, className)}
      style={{ width: size, height: size, ...style }}
    />
  );
}

export function AppTableTextCell({
  tone = 'primary',
  copyValue,
  copyLabel = 'Value',
  truncate = true,
  className,
  title,
  as,
  onClick,
  children,
  ...props
}: {
  readonly tone?: 'primary' | 'meta';
  /** When set, click copies this value. Nested controls keep their own handlers. */
  readonly copyValue?: string;
  readonly copyLabel?: string;
  /** Ellipsis truncate (default). Set false when the column sizes to content. */
  readonly truncate?: boolean;
  readonly as?: ElementType;
  readonly className?: string;
  readonly title?: string;
  readonly onClick?: (event: MouseEvent<HTMLElement>) => void;
  readonly children?: ReactNode;
} & Omit<
  ComponentPropsWithoutRef<'span'>,
  'className' | 'title' | 'onClick' | 'children'
>) {
  const textClassName = cn(
    tone === 'meta' ? APP_TABLE_META_TEXT_CLASSNAME : APP_TABLE_TEXT_CLASSNAME,
    truncate ? 'truncate' : 'overflow-visible whitespace-nowrap',
    className
  );
  const resolvedTitle =
    title ??
    (copyValue
      ? `${typeof children === 'string' ? children : copyLabel} (⌘/Ctrl-click to copy)`
      : typeof children === 'string'
        ? children
        : undefined);
  const resolvedAriaLabel = copyValue
    ? `Copy ${copyLabel}: ${copyValue}. Press Command or Control while clicking to copy.`
    : props['aria-label'];

  const handleCopyClick = (event: MouseEvent<HTMLElement>) => {
    // Never stopPropagation — primary row chrome (select / open) must
    // still fire when the user clicks a pasteable meta/title cell.
    // Copy is ⌘/Ctrl-click only so a plain click is row interaction.
    if (
      copyValue &&
      (event.metaKey || event.ctrlKey) &&
      typeof navigator !== 'undefined' &&
      navigator.clipboard?.writeText
    ) {
      void navigator.clipboard.writeText(copyValue).catch(() => {});
    }
    onClick?.(event);
  };

  if (copyValue && as == null) {
    return (
      <Button
        {...props}
        type='button'
        variant='link'
        size='sm'
        onClick={handleCopyClick}
        title={resolvedTitle}
        aria-label={resolvedAriaLabel}
        data-app-table-cell={tone === 'meta' ? 'meta' : 'text'}
        className={COPY_BUTTON_LAYOUT_CLASSNAME}
      >
        <span
          className={cn('min-w-0', textClassName)}
          data-app-table-label='true'
        >
          {children}
        </span>
      </Button>
    );
  }

  const Comp: ElementType = as ?? 'span';
  return (
    <Comp
      {...props}
      onClick={onClick}
      title={resolvedTitle}
      aria-label={resolvedAriaLabel}
      data-app-table-cell={tone === 'meta' ? 'meta' : 'text'}
      data-app-table-label='true'
      className={textClassName}
    >
      {children}
    </Comp>
  );
}

export function AppTableNumericCell({
  className,
  copyValue,
  copyLabel = 'Value',
  title,
  children,
  ...props
}: {
  readonly copyValue?: string;
  readonly copyLabel?: string;
  readonly className?: string;
  readonly title?: string;
  readonly children?: ReactNode;
} & Omit<
  ComponentPropsWithoutRef<'span'>,
  'className' | 'title' | 'children'
>) {
  if (copyValue) {
    return (
      <Button
        {...props}
        type='button'
        variant='link'
        size='sm'
        data-app-table-cell='numeric'
        title={
          title ??
          `${typeof children === 'string' ? children : copyLabel} (⌘/Ctrl-click to copy)`
        }
        aria-label={`Copy ${copyLabel}: ${copyValue}. Press Command or Control while clicking to copy.`}
        onClick={event => {
          if (
            (event.metaKey || event.ctrlKey) &&
            typeof navigator !== 'undefined' &&
            navigator.clipboard?.writeText
          ) {
            void navigator.clipboard.writeText(copyValue).catch(() => {});
          }
        }}
        className={cn(COPY_BUTTON_LAYOUT_CLASSNAME, 'justify-end')}
      >
        <span className={cn(APP_TABLE_NUMERIC_CLASSNAME, className)}>
          {children}
        </span>
      </Button>
    );
  }

  return (
    <span
      {...props}
      data-app-table-cell='numeric'
      title={title ?? (typeof children === 'string' ? children : undefined)}
      className={cn(APP_TABLE_NUMERIC_CLASSNAME, className)}
    >
      {children}
    </span>
  );
}

// Keep the attr constant referenced so tree-shaking never drops the contract.
void APP_TABLE_CELL_ATTR;
