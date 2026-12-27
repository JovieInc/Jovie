'use client';

import { SimpleTooltip } from '@jovie/ui';
import { ArrowLeftRight, Star } from 'lucide-react';
import {
  meetsVisitThreshold,
  readProfileVisits,
} from '@/lib/audience/profile-visits';
import { cn } from '@/lib/utils';

export interface AudienceReturningCellProps {
  readonly visits: number;
  readonly className?: string;
}

/** Pre-allocated icon elements to avoid creating components during render. */
const RETURNING_ICON = (
  <ArrowLeftRight
    className='h-3.5 w-3.5 shrink-0 text-info'
    aria-hidden='true'
  />
);
const FIRST_ICON = (
  <Star className='h-3.5 w-3.5 shrink-0 text-warning' aria-hidden='true' />
);
export function AudienceReturningCell({
  visits,
  className,
}: AudienceReturningCellProps) {
  const reading = readProfileVisits(visits);
  if (reading.state !== 'measured') return null;
  const returning = meetsVisitThreshold(reading, 'returning');
  const icon = returning ? RETURNING_ICON : FIRST_ICON;
  const label = returning ? 'Returning' : 'First visit';

  return (
    <SimpleTooltip content={label} side='top'>
      <div className={cn('flex items-center justify-center w-8', className)}>
        {icon}
      </div>
    </SimpleTooltip>
  );
}
