'use client';

import { useEffect, useState } from 'react';
import { UpgradeHeading } from '@/components/organisms/billing/UpgradeScreen';
import { PROOF_REVIEW_MS } from '@/lib/claim/artist-proof';

function reviewTime(sentAt: string, now: Date, local: boolean) {
  const due = new Date(Date.parse(sentAt) + PROOF_REVIEW_MS);
  if (!(due.getTime() > now.getTime())) return null;
  const time = due.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    ...(!local && { timeZone: 'UTC' }),
  });
  if (!local) return time + ' UTC';
  const day = due.toDateString() === now.toDateString() ? 'today' : 'tomorrow';
  return time + ' ' + day;
}

export function useReviewTime(sentAt?: string, initial?: Date) {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    if (!sentAt) return;
    const start = Date.now();
    const offset = initial ? initial.getTime() - start : 0;
    const update = () => setNow(new Date(Date.now() + offset));
    update();
    const timer = setInterval(update, 30000);
    return () => clearInterval(timer);
  }, [sentAt, initial]);
  return sentAt && (now || initial)
    ? reviewTime(sentAt, now ?? initial ?? new Date(), !!now)
    : null;
}

export function ClaimHeading({
  title,
  body,
}: {
  readonly title: string;
  readonly body: string;
}) {
  return (
    <>
      <UpgradeHeading>{title}</UpgradeHeading>
      <p className='mt-2 text-balance text-base leading-5 text-secondary-token sm:mt-3 sm:leading-6'>
        {body}
      </p>
    </>
  );
}
