import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface SettingsPanelProps {
  readonly id?: string;
  readonly title?: ReactNode;
  readonly description?: ReactNode;
  readonly actions?: ReactNode;
  readonly children: ReactNode;
  readonly className?: string;
  readonly headerClassName?: string;
  readonly titleClassName?: string;
  readonly descriptionClassName?: string;
  readonly actionsClassName?: string;
  readonly cardClassName?: string;
  /** Optional body wrapper for spacing between the panel's children. */
  readonly bodyClassName?: string;
}

export function SettingsPanel({
  id,
  title,
  description,
  actions,
  children,
  className,
  headerClassName,
  titleClassName,
  descriptionClassName,
  actionsClassName,
  cardClassName,
  bodyClassName,
}: Readonly<SettingsPanelProps>) {
  const hasHeader = Boolean(title || description || actions);

  return (
    <div id={id} className={cn('space-y-2', className)}>
      {hasHeader ? (
        <div
          className={cn(
            'flex flex-wrap items-start justify-between gap-2 sm:gap-2.5',
            headerClassName
          )}
        >
          <div className='min-w-0 flex-1 space-y-0.5'>
            {title ? (
              <h3
                className={cn(
                  'text-xs font-normal text-tertiary-token',
                  titleClassName
                )}
              >
                {title}
              </h3>
            ) : null}
            {description ? (
              <p
                className={cn(
                  'max-w-[56ch] text-xs leading-4 text-secondary-token',
                  descriptionClassName
                )}
              >
                {description}
              </p>
            ) : null}
          </div>
          {actions ? (
            <div
              className={cn(
                'flex shrink-0 items-center gap-2',
                actionsClassName
              )}
            >
              {actions}
            </div>
          ) : null}
        </div>
      ) : null}

      <div data-settings-panel-body='' className={cn('min-w-0', cardClassName)}>
        {bodyClassName ? (
          <div className={bodyClassName}>{children}</div>
        ) : (
          children
        )}
      </div>
    </div>
  );
}

export interface SettingsGroupProps {
  /** Plain section heading above the group. */
  readonly title?: string;
  /** One control beside the heading, such as an Add button. */
  readonly action?: ReactNode;
  /** SettingsRow elements, stacked with no card or hairlines between them. */
  readonly children: ReactNode;
  readonly 'data-testid'?: string;
}

/**
 * SettingsGroup is one settings section: a quiet heading over plain rows.
 * Groups are separated by space alone (no card, no hairlines), and it takes
 * no description, padding or className, so every settings page shares one
 * rhythm and both row edges line up down the whole column.
 * SettingsPanel above is the legacy shape; its consumers move here.
 */
export function SettingsGroup({
  title,
  action,
  children,
  'data-testid': testId,
}: Readonly<SettingsGroupProps>) {
  return (
    <div className='space-y-1' data-testid={testId}>
      {title || action ? (
        <div className='flex min-h-8 items-center justify-between gap-2'>
          {title ? (
            <h2 className='text-xs font-normal text-balance text-tertiary-token'>
              {title}
            </h2>
          ) : null}
          {action ? (
            <div className='ms-auto flex shrink-0 items-center'>{action}</div>
          ) : null}
        </div>
      ) : null}
      <div data-settings-group=''>{children}</div>
    </div>
  );
}
