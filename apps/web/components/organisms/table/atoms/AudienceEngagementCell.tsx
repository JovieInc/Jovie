'use client';

import { SimpleTooltip } from '@jovie/ui';
import { Flame, Minus, TrendingUp } from 'lucide-react';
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
  // A member we never saw arrive has no visit count, only an intent.
  const measured = readProfileVisits(visits).state === 'measured';

  return (
    <SimpleTooltip
      content={
        measured
          ? `${visits} ${visits === 1 ? 'visit' : 'visits'} · ${label}`
          : label
      }
      side='top'
    >
      <div
        className={cn(
          'flex items-center gap-1.5 text-app text-secondary-token',
          className
        )}
      >
        {measured ? (
          <span className='tabular-nums font-book'>{visits}</span>
        ) : null}
        <IconComponent
          className={cn('h-4 w-4 shrink-0', color)}
          aria-hidden='true'
        />
        {measured ? null : <span className='font-book'>{label}</span>}
      </div>
    </SimpleTooltip>
  );
}
