'use client';

import { memo } from 'react';
import { SocialIcon } from '@/components/atoms/SocialIcon';
import { MeterCell } from '@/components/organisms/table/cells/MeterCell';
import { detectPlatformByHost } from '@/lib/utils/platform-detection';
import type { AudienceMember } from '@/types';
import { isSsrNowMs, useNowMs } from './NowMsContext';

export interface AudienceLastCellProps {
  readonly lastSeenAt?: string | null;
  readonly member?: Pick<
    AudienceMember,
    'createdAt' | 'referrerHistory' | 'visits' | 'lastSeenAt'
  >;
}

const month = new Intl.DateTimeFormat('en', { month: 'short' });
function tile(seen: Date, now: number) {
  const minutes = Math.max(0, Math.floor((now - seen.getTime()) / 60000));
  if (minutes < 60) return [minutes, 'min'];
  const hours = Math.floor(minutes / 60);
  return hours < 24
    ? [hours, hours === 1 ? 'hour' : 'hours']
    : [seen.getDate(), month.format(seen)];
}

export const AudienceLastCell = memo(function AudienceLastCell({
  member,
  lastSeenAt = member?.lastSeenAt,
}: AudienceLastCellProps) {
  const now = useNowMs();
  const seen = new Date(lastSeenAt ?? '');
  const valid = !isSsrNowMs(now) && Number.isFinite(seen.getTime());
  const [number, unit] = valid ? tile(seen, now) : ['—', ''];
  // Bounded history can lose the first referrer. Never substitute a later one.
  const first = member?.referrerHistory.find(
    r => r.timestamp === member.createdAt
  );
  const source = first && detectPlatformByHost(first.url)?.id;
  const visits = member?.visits;
  const label = visits === 1 ? '1 visit' : `${visits} visits`;
  return (
    <div className='ml-auto flex justify-end shrink-0 items-center gap-3 text-secondary-token'>
      {source && (
        <SocialIcon
          platform={source}
          aria-hidden={false}
          aria-label={`First visit from ${source}`}
        />
      )}
      {visits != null && (
        <div role='img' aria-label={label} title={label}>
          <div aria-hidden='true'>
            <MeterCell value={visits} max={5} bars={5} label='Visits' />
          </div>
        </div>
      )}
      <time
        dateTime={valid ? (lastSeenAt ?? undefined) : undefined}
        title={valid ? seen.toLocaleString() : undefined}
        className='size-8.5 flex flex-col items-center justify-center rounded-lg bg-surface-2 text-sm leading-none tabular-nums text-primary-token'
      >
        {number}
        <span className='text-[9px] leading-tight text-secondary-token'>
          {unit}
        </span>
      </time>
    </div>
  );
});
