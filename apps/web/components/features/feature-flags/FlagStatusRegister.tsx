import {
  type FlagStatus,
  type FlagStatusRow,
  groupFlagStatusRows,
} from '@/lib/flags/flag-status';
import { cn } from '@/lib/utils';

const GROUP_LABELS: Record<FlagStatus, string> = {
  waiting: 'Waiting',
  unknown: 'Unknown',
  live: 'Live',
};

const GROUP_HEADINGS: Record<FlagStatus, string> = {
  waiting: 'Features waiting to go live',
  unknown: 'Features whose status this deployment could not resolve',
  live: 'Features already live',
};

export interface FlagStatusRegisterProps {
  readonly rows: readonly FlagStatusRow[];
  readonly className?: string;
}

/**
 * Compact home status register for code flags: one bullet per feature with the
 * single line that says what it is waiting on, or what it delivers once live.
 * Dense rows, small type, no nested cards.
 */
export function FlagStatusRegister({
  rows,
  className,
}: FlagStatusRegisterProps) {
  const groups = groupFlagStatusRows(rows);
  if (groups.length === 0) return null;

  return (
    <section
      aria-labelledby='flag-status-register-title'
      data-testid='flag-status-register'
      className={cn('flex flex-col gap-4', className)}
    >
      <div>
        <h2
          id='flag-status-register-title'
          className='text-balance text-2xs font-semibold uppercase tracking-wider text-tertiary-token'
        >
          Feature Status
        </h2>
        <p className='text-2xs leading-snug text-quaternary-token'>
          Flag values resolved in this deployment.
        </p>
      </div>
      {groups.map(group => (
        <div
          key={group.status}
          className='flex flex-col gap-2'
          data-testid={`flag-status-group-${group.status}`}
        >
          <h3 className='text-balance text-2xs font-semibold text-secondary-token'>
            {GROUP_LABELS[group.status]}
            <span className='ml-1.5 font-normal tabular-nums text-quaternary-token'>
              {group.rows.length}
            </span>
            <span className='sr-only'>: {GROUP_HEADINGS[group.status]}</span>
          </h3>
          <ul
            aria-label={GROUP_HEADINGS[group.status]}
            className='flex list-disc flex-col gap-2 pl-4 marker:text-quaternary-token'
          >
            {group.rows.map(row => (
              <li
                key={row.flag}
                data-testid={`flag-status-${row.flag}`}
                data-flag-status={row.status}
                className='min-w-0 pl-0.5'
              >
                <span className='block text-xs font-medium leading-snug text-primary-token'>
                  {row.capability}
                </span>
                <span className='block text-2xs leading-snug text-secondary-token'>
                  {row.detail}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
