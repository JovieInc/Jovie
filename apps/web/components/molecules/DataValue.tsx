import { Button } from '@jovie/ui';
import { cn } from '@/lib/utils';
import {
  type DataNumberOptions,
  formatDataNumber,
  MISSING_DATA_VALUE,
} from '@/lib/utils/format-number';

type DataValueState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'stale'; readonly updatedAgo: string }
  | { readonly kind: 'error'; readonly onRetry: () => void };

interface DataValueProps {
  readonly value: string | number | null | undefined;
  readonly format?: DataNumberOptions;
  readonly state?: DataValueState;
  readonly className?: string;
}

/** Keep every state in the same line box. Use a sized parent for async values. */
export function DataValue({ value, format, state, className }: DataValueProps) {
  const display =
    typeof value === 'number'
      ? formatDataNumber(value, format)
      : (value ?? MISSING_DATA_VALUE);
  const missing = display === MISSING_DATA_VALUE;
  const fullValue =
    typeof value === 'number' && format?.notation === 'compact'
      ? formatDataNumber(value, { ...format, notation: 'standard' })
      : display;
  return (
    <span
      className={cn(
        'flex h-lh min-w-0 max-w-full items-center gap-1 whitespace-nowrap tabular-nums',
        className
      )}
      data-value-state={state?.kind ?? (missing ? 'missing' : 'ready')}
    >
      {state?.kind === 'loading' ? (
        <span className='flex w-full items-center' role='status'>
          <span className='sr-only'>Loading value</span>
          <span
            aria-hidden='true'
            className='skeleton h-2.5 w-full rounded-sm motion-reduce:animate-none motion-reduce:bg-none'
          />
        </span>
      ) : (
        <span
          className={cn('min-w-0 truncate', missing && 'text-tertiary-token')}
          title={missing ? undefined : fullValue}
        >
          {missing ? <span className='sr-only'>No value</span> : null}
          <span aria-hidden={missing || undefined}>{display}</span>
        </span>
      )}
      {state?.kind === 'stale' ? (
        <span
          className='min-w-0 truncate text-2xs text-tertiary-token'
          title={`Updated ${state.updatedAgo} ago`}
        >
          Updated {state.updatedAgo} ago
        </span>
      ) : null}
      {state?.kind === 'error' ? (
        <Button
          type='button'
          variant='link'
          size='sm'
          className='shrink-0'
          onClick={state.onRetry}
          aria-label='Retry Loading Value'
        >
          Retry
        </Button>
      ) : null}
    </span>
  );
}
