import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { getCachedAuth } from '@/lib/auth/cached';
import { claimStateHref } from '@/lib/claim/artist-offer-claim';
import { readCheckoutClaimState } from '@/lib/claim/checkout-claim-state.server';
import { getStripePriceIds } from '@/lib/stripe/price-ids';
import { YoutubeThumbnailCheckoutClient } from './YoutubeThumbnailCheckoutClient';

export const metadata: Metadata = {
  title: 'YouTube Thumbnails Founder Checkout',
  robots: { index: false, follow: false },
};

async function YoutubeThumbnailCheckout() {
  const { userId } = await getCachedAuth();
  const claimState = userId ? await readCheckoutClaimState(userId) : 'clear';
  if (claimState === 'turned_down') redirect(claimStateHref('turned_down'));

  return (
    <YoutubeThumbnailCheckoutClient
      priceId={getStripePriceIds().youtubeThumbnailsFounderMonthly ?? null}
      proofPending={claimState === 'proof_pending'}
    />
  );
}

export default function YoutubeThumbnailCheckoutPage() {
  return (
    <Suspense
      fallback={<div className='mx-auto min-h-[28rem] max-w-xl skeleton' />}
    >
      <YoutubeThumbnailCheckout />
    </Suspense>
  );
}
