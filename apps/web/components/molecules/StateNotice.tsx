'use client';

import { Button, ProgressBar } from '@jovie/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * The one way the app says where something stands.
 *
 * - `row`: one line in a list or settings page, action at the right edge.
 * - `bar`: takes over the Ask Jovie bar, or floats where it sits, when the
 *   state blocks what the person came to do.
 * - `panel`: a section of a side panel that is empty, waiting or didn't load.
 * - `fan`: the public side, centered, on an artist's page.
 *
 * No box, no icon chip, no color. A state that needs the person has one white
 * button; every other action is a word. A failure always says what fixes it.
 */
export type StateNoticeAction =
  | { readonly label: string; readonly href: string }
  | {
      readonly label: string;
      readonly onClick: () => void;
      readonly pending?: boolean;
    };

export interface StateNoticeProps {
  /** Key in `docs/design-system/states.json`; the ship gate reads it. */
  readonly state: string;
  readonly shape?: 'row' | 'bar' | 'panel' | 'fan';
  readonly title: string;
  readonly detail?: string;
  readonly icon?: ReactNode;
  /** White button. Only when the person is what it waits on. */
  readonly action?: StateNoticeAction;
  /** Quiet word. */
  readonly quiet?: StateNoticeAction;
  /** A real count, or `true` while the total isn't known. */
  readonly progress?: { readonly done: number; readonly total: number } | true;
  /** A failure the person has just caused or must act on is announced at once. */
  readonly urgent?: boolean;
  readonly className?: string;
}

function NoticeAction({
  action,
  solid,
}: Readonly<{ action: StateNoticeAction; solid: boolean }>) {
  const variant = solid ? 'primary' : 'tertiary';
  if ('href' in action)
    return (
      <Button asChild variant={variant} size='sm' className='shrink-0'>
        <Link href={action.href} prefetch={false}>
          {action.label}
        </Link>
      </Button>
    );
  return (
    <Button
      variant={variant}
      size='sm'
      className='shrink-0'
      loading={action.pending || undefined}
      onClick={action.onClick}
    >
      {action.label}
    </Button>
  );
}

function NoticeProgress({
  progress,
  label,
}: Readonly<{
  progress: NonNullable<StateNoticeProps['progress']>;
  label: string;
}>) {
  const known = progress !== true && progress.total > 0;
  return (
    <ProgressBar
      value={known ? (100 * progress.done) / progress.total : undefined}
      indeterminate={!known}
      aria-label={label}
    />
  );
}

export function StateNotice({
  state,
  shape = 'row',
  title,
  detail,
  icon,
  action,
  quiet,
  progress,
  urgent = false,
  className,
}: StateNoticeProps) {
  const live = urgent
    ? ({ role: 'alert' } as const)
    : ({ role: 'status' } as const);
  const count =
    progress && progress !== true && progress.total > 0
      ? `${progress.done} of ${progress.total}`
      : null;
  const actions = (
    <>
      {quiet ? <NoticeAction action={quiet} solid={false} /> : null}
      {action ? <NoticeAction action={action} solid /> : null}
    </>
  );

  if (shape === 'fan')
    return (
      <div
        {...live}
        data-customer-state={state}
        className={cn(
          'mx-auto flex w-full max-w-80 flex-col items-center gap-1.5 px-5 py-8 text-center text-balance',
          className
        )}
      >
        <p className='text-lg font-semibold tracking-tight text-primary-token'>
          {title}
        </p>
        {detail ? (
          <p className='text-sm text-secondary-token'>{detail}</p>
        ) : null}
        {action || quiet ? (
          <div className='mt-3 flex items-center gap-5'>{actions}</div>
        ) : null}
      </div>
    );

  if (shape === 'panel')
    return (
      <div
        {...live}
        data-customer-state={state}
        className={cn('flex flex-col items-start gap-0.5 py-2', className)}
      >
        <p className='text-app font-medium text-primary-token'>{title}</p>
        {detail ? (
          <p className='text-app text-pretty text-tertiary-token'>{detail}</p>
        ) : null}
        {progress ? (
          <div className='mt-2 w-full'>
            <NoticeProgress progress={progress} label={title} />
          </div>
        ) : null}
        {action || quiet ? (
          <div className='mt-2 flex items-center gap-5'>{actions}</div>
        ) : null}
      </div>
    );

  if (shape === 'bar')
    return (
      <div
        {...live}
        data-customer-state={state}
        className={cn(
          'flex min-h-14 w-full items-center gap-4 rounded-3xl border border-subtle bg-surface-1 py-2 ps-5 pe-3',
          className
        )}
      >
        <div className='min-w-0 flex-1'>
          <p className='text-app font-medium text-pretty text-primary-token'>
            {title}
          </p>
          {detail ? (
            <p className='text-xs text-pretty text-tertiary-token'>{detail}</p>
          ) : null}
        </div>
        <div className='flex shrink-0 items-center gap-5'>{actions}</div>
      </div>
    );

  return (
    <div
      {...live}
      data-customer-state={state}
      className={cn('flex w-full flex-col justify-center py-1.5', className)}
    >
      <div className='flex min-h-8 w-full items-center gap-3'>
        {icon ? (
          <span className='flex size-4 shrink-0 items-center justify-center text-tertiary-token [&_svg]:size-4'>
            {icon}
          </span>
        ) : null}
        <div className='min-w-0 flex-1 sm:flex sm:items-baseline sm:gap-3'>
          <p className='text-app font-medium text-primary-token sm:shrink-0'>
            {title}
          </p>
          {detail ? (
            <p className='text-app text-pretty text-tertiary-token'>{detail}</p>
          ) : null}
        </div>
        {count ? (
          <span className='shrink-0 text-app text-tertiary-token tabular-nums'>
            {count}
          </span>
        ) : null}
        <div className='flex shrink-0 items-center gap-5 empty:hidden'>
          {actions}
        </div>
      </div>
      {progress ? (
        <div className={cn('pt-1.5', icon && 'ps-7')}>
          <NoticeProgress progress={progress} label={title} />
        </div>
      ) : null}
    </div>
  );
}
