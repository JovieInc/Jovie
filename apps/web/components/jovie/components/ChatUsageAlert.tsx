'use client';

import { type ReactNode, useEffect } from 'react';
import { StateNotice } from '@/components/molecules/StateNotice';
import { UpgradeButton } from '@/components/molecules/UpgradeButton';
import { getArtistPresenceMonthlyPrice } from '@/lib/billing/artist-presence-upgrade';
import { cadencePhrase } from '@/lib/billing/offer';
import { formatVerifiedPriceLabel } from '@/lib/billing/verified-upgrade';
import { getChatUsageCopy } from '@/lib/chat-usage/copy';
import { getEntitlements } from '@/lib/entitlements/registry';
import { useChatUsageQuery, usePricingOptionsQuery } from '@/lib/queries';

export function ChatUsageAlert({
  children,
  suppressWarning,
}: {
  readonly children?: ReactNode;
  readonly suppressWarning?: boolean;
}) {
  const { data, refetch } = useChatUsageQuery();
  const state = data && getChatUsageCopy(data).state;
  const reset = Date.parse(data?.resetAt ?? '');
  useEffect(() => {
    if (state !== 'exhausted' || !Number.isFinite(reset)) return;
    const delay = reset - Date.now();
    if (delay <= 0 || delay > 2147482000) return;
    const timer = setTimeout(() => void refetch(), delay + 1000);
    return () => clearTimeout(timer);
  }, [reset, refetch, state]);

  if (!data || state !== 'exhausted')
    return (
      <>
        {!suppressWarning && data && state === 'near_limit' ? (
          /* design: messages-out */
          <p role='status' className='mb-1.5 text-xs text-tertiary-token'>
            {data.remaining} {data.remaining === 1 ? 'message' : 'messages'}{' '}
            left this week
          </p>
        ) : null}
        {children}
      </>
    );

  const title = `That’s your ${data.weeklyLimit} messages this week`;
  if (getEntitlements(data.plan) === getEntitlements('free'))
    return <GetMoreMessages title={title} />;
  const day = Number.isFinite(reset)
    ? new Intl.DateTimeFormat('en-US', { weekday: 'long' }).format(reset)
    : null;
  return (
    <StateNotice
      state='messages-out'
      shape='bar'
      title={title}
      detail={day ? `You have more on ${day}` : undefined}
    />
  );
}

/** Asks for the price only once someone is out of messages. */
function GetMoreMessages({ title }: { readonly title: string }) {
  const { data } = usePricingOptionsQuery();
  const priceId = getArtistPresenceMonthlyPrice(
    data?.options ?? [],
    data?.priceLock
  );
  const monthly = formatVerifiedPriceLabel(
    data?.options.find(option => option.priceId === priceId)
  )?.replace(/\/mo$/, '');
  const offer = `Pro gives you ${getEntitlements('pro').limits.aiWeeklyMessageLimit} a week`;
  return (
    <UpgradeButton
      notice={{
        shape: 'bar',
        title,
        detail: monthly
          ? `${offer}, for ${monthly} ${cadencePhrase('month')}`
          : offer,
      }}
    />
  );
}
