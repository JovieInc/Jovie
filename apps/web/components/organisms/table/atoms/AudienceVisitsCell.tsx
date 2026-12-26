'use client';

import { AudienceIntentBadge } from '@/features/dashboard/atoms/AudienceIntentBadge';
import { readProfileVisits } from '@/lib/audience/profile-visits';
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
  const reading = readProfileVisits(visits);
  if (reading.state !== 'measured')
    return <AudienceIntentBadge intentLevel={intentLevel} />;
  return (
    <div className={cn('flex items-center gap-1.5 text-app', className)}>
      <span className='font-caption'>{visits}</span>
      <AudienceIntentBadge intentLevel={intentLevel} />
    </div>
  );
}
