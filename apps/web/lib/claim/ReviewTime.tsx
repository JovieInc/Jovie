'use client';

import { useEffect, useState } from 'react';
import { UpgradeHeading } from '@/components/organisms/billing/UpgradeScreen';
import { PROOF_REVIEW_MS } from '@/lib/claim/artist-proof';

export function reviewTime(sentAt: string, now: Date, local: boolean) {
  const due = new Date(Date.parse(sentAt) + PROOF_REVIEW_MS);
  if (!(due.getTime() > now.getTime())) return null;
  const time = due.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    ...(!local && { timeZone: 'UTC' }),
  });
  if (!local) return time + ' UTC';
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const day =
    due.toDateString() === now.toDateString()
      ? 'today'
      : due.toDateString() === tomorrow.toDateString()
        ? 'tomorrow'
        : due.toLocaleDateString('en-US', { weekday: 'long' });
  return time + ' ' + day;
}

export function useReviewTime(sentAt?: string, initial?: Date) {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    if (!sentAt) return;
    const start = Date.now();
    function update() {
      setNow(
        new Date(
          initial ? initial.getTime() + (Date.now() - start) : Date.now()
        )
      );
    }
    update();
    const timer = setInterval(update, 30000);
    return () => clearInterval(timer);
  }, [sentAt, initial]);
  return sentAt && (now || initial)
    ? reviewTime(sentAt, now ?? initial ?? new Date(), !!now)
    : null;
}

export function ReviewHeading({
  sentAt,
  initial,
  place,
}: {
  readonly sentAt: string;
  readonly initial: Date;
  readonly place: string;
}) {
  const time = useReviewTime(sentAt, initial);
  return (
    <ClaimHeading
      title={
        time
          ? 'We’re checking it’s you.'
          : 'This is taking longer than we said.'
      }
      body={
        time
          ? `A person looks at your ${place} by ${time}. Leave the line up until then.`
          : 'You don’t need to do anything. Leave the line up.'
      }
    />
  );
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
      <p className='mt-2 text-balance text-(length:--linear-body-size) leading-5.5 text-secondary-token sm:mt-3 sm:text-(length:--linear-body-lg-size-lg) sm:leading-6'>
        {body}
      </p>
    </>
  );
}
