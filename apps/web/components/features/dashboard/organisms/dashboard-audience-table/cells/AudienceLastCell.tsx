'use client';

import { memo } from 'react';
import { SocialIcon } from '@/components/atoms/SocialIcon';
import { MeterCell } from '@/components/organisms/table/cells/MeterCell';
import { readProfileVisits, visitSummary } from '@/lib/audience/profile-visits';
import { detectPlatformByHost } from '@/lib/utils/platform-detection';
import type { AudienceMember } from '@/types';
import { isSsrNowMs, useNowMs } from './NowMsContext';

export interface AudienceLastCellProps {
  readonly lastSeenAt?: string | null;
  readonly member?: AudienceMember;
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
  const nowMs = useNowMs();
  // SSR has no stable clock: a dash avoids a "now -> 5d" flicker on hydration.
  const seen = new Date(lastSeenAt ?? '');
  const valid = !isSsrNowMs(nowMs) && Number.isFinite(seen.getTime());
  const [number, unit] = valid ? tile(seen, nowMs) : ['—', ''];
  // Bounded history can lose the first referrer. Never substitute a later one.
  const first = member?.referrerHistory.find(
    r => r.timestamp === member.createdAt
  );
  const source = first && detectPlatformByHost(first.url)?.id;
  const visits = readProfileVisits(member?.visits);
  const label = member && visitSummary(member);
  return (
    <div className='ml-auto flex justify-end shrink-0 items-center gap-3 text-secondary-token'>
      {source && (
        <SocialIcon
          platform={source}
          aria-hidden={false}
          aria-label={`First seen via ${source}`}
        />
      )}
      {visits.state === 'measured' && (
        <div role='img' aria-label={label} title={label}>
          <div aria-hidden='true'>
            <MeterCell value={visits.value} max={5} bars={5} label='Visits' />
          </div>
        </div>
      )}
      <time
        dateTime={valid ? (lastSeenAt ?? undefined) : undefined}
        title={valid ? seen.toLocaleString() : undefined}
        className='size-(--audience-tile) flex flex-col items-center justify-center rounded-lg bg-surface-3 text-sm leading-none tabular-nums text-primary-token'
      >
        {number}
        <span className='text-(length:--audience-unit) leading-tight text-secondary-token'>
          {unit}
        </span>
      </time>
    </div>
  );
});
