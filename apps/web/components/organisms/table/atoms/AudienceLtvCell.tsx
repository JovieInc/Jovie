'use client';

import { SimpleTooltip } from '@jovie/ui';
import { DataValue } from '@/components/organisms/table/cells/DataValue';
import { cn } from '@/lib/utils';
import { formatDataNumber } from '@/lib/utils/format-number';
import { calculateLtv, type LtvBreakdown } from '@/lib/utils/ltv';

export interface AudienceLtvCellProps {
  readonly tipAmountTotalCents: number;
  readonly tipCount: number;
  readonly visits: number;
  readonly engagementScore: number;
  readonly streamingClicks?: number;
  readonly tipClickValueCents?: number;
  readonly merchSalesCents?: number;
  readonly ticketSalesCents?: number;
  readonly className?: string;
}

const TIER_STYLES = {
  none: 'text-tertiary-token',
  low: 'text-secondary-token',
  medium: 'text-warning-text font-caption',
  high: 'text-success-text font-semibold',
} as const;

const ltvFormat = { kind: 'currency', currency: 'USD' } as const;

function formatDollars(cents: number): string {
  return formatDataNumber(cents / 100, ltvFormat);
}

function LtvTooltipContent({
  breakdown,
}: {
  readonly breakdown: LtvBreakdown;
}) {
  return (
    <div className='flex min-w-56 flex-col gap-1.5 text-xs'>
      <div className='flex items-center justify-between gap-4 border-b border-subtle pb-1.5'>
        <span className='font-caption text-primary-token'>Lifetime Value</span>
        <span className='font-caption text-primary-token'>
          {formatDollars(breakdown.totalValueCents)}
        </span>
      </div>
      <div className='flex justify-between gap-4'>
        <span className='text-tertiary-token'>Streaming clicks</span>
        <span className='text-secondary-token'>
          {formatDataNumber(breakdown.streamingClicks)} ·{' '}
          {formatDollars(breakdown.streamingValueCents)}
        </span>
      </div>
      <div className='flex justify-between gap-4'>
        <span className='text-tertiary-token'>Tips</span>
        <span className='text-secondary-token'>
          {formatDataNumber(breakdown.tipCount)} ·{' '}
          {formatDollars(breakdown.tipClickValueCents)}
        </span>
      </div>
      <div className='flex justify-between gap-4'>
        <span className='text-tertiary-token'>Merch sales</span>
        <span className='text-secondary-token'>
          {formatDollars(breakdown.merchSalesCents)}
        </span>
      </div>
      <div className='flex justify-between gap-4'>
        <span className='text-tertiary-token'>Ticket sales</span>
        <span className='text-secondary-token'>
          {formatDollars(breakdown.ticketSalesCents)}
        </span>
      </div>
    </div>
  );
}

export function AudienceLtvCell({
  tipAmountTotalCents,
  tipCount,
  visits,
  engagementScore,
  streamingClicks,
  tipClickValueCents,
  merchSalesCents,
  ticketSalesCents,
  className,
}: AudienceLtvCellProps) {
  const breakdown = calculateLtv({
    tipAmountTotalCents,
    tipCount,
    visits,
    engagementScore,
    streamingClicks: streamingClicks ?? 0,
    tipClickValueCents: tipClickValueCents ?? 0,
    merchSalesCents: merchSalesCents ?? 0,
    ticketSalesCents: ticketSalesCents ?? 0,
  });

  const content = (
    <div className={cn('flex items-center text-app', className)}>
      <DataValue
        className={TIER_STYLES[breakdown.tier]}
        value={breakdown.totalValueCents / 100}
        format={ltvFormat}
      />
    </div>
  );

  if (breakdown.tier === 'none') {
    return content;
  }

  return (
    <SimpleTooltip
      content={<LtvTooltipContent breakdown={breakdown} />}
      side='top'
    >
      {content}
    </SimpleTooltip>
  );
}
