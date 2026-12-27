import type { PriceMapping } from '@/lib/stripe/config';
import { activation } from './activation';
export async function recordCheckout(
  userId: string,
  session: { created: number },
  offer: PriceMapping | null,
  source?: string
) {
  if (source === 'youtube_thumbnails') return;
  const active = activation();
  const at = session.created * 1000;
  const since = Math.min(
    active.checkout ?? Infinity,
    active['founder-checkout'] ?? Infinity
  );
  if (!offer?.amount || !(at >= since)) return;
  const { isSelfServiceOffer } = await import('@/lib/billing/offer-truth');
  if (!isSelfServiceOffer(offer.plan, offer.interval)) return;
  const { checkoutOpened } = await import('./server');
  await checkoutOpened(userId, at, offer);
}
export async function runLifecycle() {
  if (!Object.keys(activation()).length) return { held: true };
  const { lifecycleJob } = await import('./server');
  return lifecycleJob();
}

export async function fanConfirmed(profileId: string) {
  if (activation().fan === undefined) return;
  try {
    const { processOwner } = await import('./server');
    await processOwner({ profileId });
  } catch (error) {
    const { captureError } = await import('@/lib/error-tracking');
    await captureError('First fan notification failed', error);
  }
}
