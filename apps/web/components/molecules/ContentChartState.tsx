import { LineChart } from '@jovie/ui/charts/line-chart';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

const PLACEHOLDER_SERIES = [
  { id: 'primary', values: [7, 8, 7, 9, 8], metric: 'other' as const },
  { id: 'secondary', values: [4, 5, 4, 6, 5], metric: 'other' as const },
  { id: 'tertiary', values: [1, 2, 1, 3, 2], metric: 'other' as const },
];

export interface ContentChartFrameProps {
  readonly children: ReactNode;
  readonly className?: string;
  readonly heightClassName?: string;
  readonly testId?: string;
}

export interface ContentChartSkeletonProps {
  readonly className?: string;
  readonly heightClassName?: string;
  readonly label?: string;
  readonly testId?: string;
}

export interface ContentChartStateProps {
  readonly state: 'empty' | 'error';
  readonly message: ReactNode;
  readonly title?: ReactNode;
  readonly action?: ReactNode;
  readonly className?: string;
  readonly heightClassName?: string;
  readonly testId?: string;
}

export function ContentChartFrame({
  children,
  className,
  heightClassName = 'h-64',
  testId,
}: Readonly<ContentChartFrameProps>) {
  return (
    <div
      className={cn(
        'flex w-full items-center rounded-lg bg-surface-0 p-4',
        heightClassName,
        className
      )}
      data-testid={testId}
    >
      {children}
    </div>
  );
}

export function ContentChartSkeleton({
  className,
  heightClassName = 'h-64',
  label = 'Loading Chart',
  testId,
}: Readonly<ContentChartSkeletonProps>) {
  return (
    <div
      className={cn(
        'w-full rounded-lg bg-surface-0',
        heightClassName,
        className
      )}
      role='status'
      aria-busy='true'
      aria-live='polite'
      data-testid={testId}
    >
      <span className='sr-only'>{label}</span>
      <div className='h-full opacity-20'>
        <LineChart series={PLACEHOLDER_SERIES} />
      </div>
    </div>
  );
}

export function ContentChartState({
  state,
  message,
  title,
  action,
  className,
  heightClassName = 'h-64',
  testId,
}: Readonly<ContentChartStateProps>) {
  return (
    <ContentChartFrame
      className={className}
      heightClassName={heightClassName}
      testId={testId}
    >
      <div
        className='mx-auto w-full max-w-sm space-y-1 text-center'
        data-state={state}
        role={state === 'error' ? 'alert' : 'status'}
      >
        {title ? (
          <p className='text-2xs font-medium tracking-normal text-secondary-token'>
            {title}
          </p>
        ) : null}
        <p className='text-app leading-5 text-secondary-token'>{message}</p>
        {action ? <div className='pt-2'>{action}</div> : null}
      </div>
    </ContentChartFrame>
  );
}
