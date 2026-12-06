'use client';

import { DataValue } from '@/components/organisms/table/cells/DataValue';
import { AudienceIntentBadge } from '@/features/dashboard/atoms/AudienceIntentBadge';
import { cn } from '@/lib/utils';
import type { AudienceIntentLevel } from '@/types';

export interface AudienceVisitsCellProps {
  readonly visits: number;
  readonly intentLevel: AudienceIntentLevel;
  readonly className?: string;
}

export function AudienceVisitsCell({
  visits,
  intentLevel,
  className,
}: AudienceVisitsCellProps) {
  return (
    <div className={cn('flex items-center gap-1.5 text-app', className)}>
      <DataValue className='font-caption' value={visits} />
      <AudienceIntentBadge intentLevel={intentLevel} />
    </div>
  );
}
