'use client';

import { SimpleTooltip } from '@jovie/ui';
import { Flame, Minus, TrendingUp } from 'lucide-react';
import { AudienceIntentBadge } from '@/features/dashboard/atoms/AudienceIntentBadge';
// @coverage-via apps/web/tests/unit/dashboard/audience-table/AudienceEngagementCell.test.tsx
import { readProfileVisits } from '@/lib/audience/profile-visits';
import { cn } from '@/lib/utils';
import type { AudienceIntentLevel } from '@/types';

export interface AudienceEngagementCellProps {
  readonly visits: number;
  readonly intentLevel: AudienceIntentLevel;
  readonly className?: string;
}

const INTENT_ICONS: Record<
  AudienceIntentLevel,
  { icon: typeof Flame; color: string; label: string }
> = {
  high: { icon: Flame, color: 'text-success', label: 'High Intent' },
  medium: {
    icon: TrendingUp,
    color: 'text-warning',
    label: 'Medium Intent',
  },
  low: { icon: Minus, color: 'text-tertiary-token', label: 'Low Intent' },
};

export function AudienceEngagementCell({
  visits,
  intentLevel,
  className,
}: AudienceEngagementCellProps) {
  const { icon: IconComponent, color, label } = INTENT_ICONS[intentLevel];

  const reading = readProfileVisits(visits);
  if (reading.state !== 'measured')
    return <AudienceIntentBadge intentLevel={intentLevel} />;
  return (
    <SimpleTooltip
      content={`${visits} ${visits === 1 ? 'visit' : 'visits'} · ${label}`}
      side='top'
    >
      <div
        className={cn(
          'flex items-center gap-1.5 text-app text-secondary-token',
          className
        )}
      >
        <span className='tabular-nums font-book'>{visits}</span>
        <IconComponent
          className={cn('h-4 w-4 shrink-0', color)}
          aria-hidden='true'
        />
      </div>
    </SimpleTooltip>
  );
}
