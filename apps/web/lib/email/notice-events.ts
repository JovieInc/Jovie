import type Stripe from 'stripe';
import type { ClaimVerificationRecord } from '@/lib/claim/claim-verification';
import { noticeEnabled } from './notice-policy';
import type { NoticePurpose } from './templates/billing-identity';

// Keep held paths out of billing, profile and provider I/O.
export async function onNotice(
  purpose: NoticePurpose,
  at: Date,
  run: (mail: typeof import('./notices.server')) => Promise<unknown>
) {
  if (!noticeEnabled(purpose, at)) return;
  try {
    await run(await import('./notices.server'));
  } catch (error) {
    const { captureError } = await import('@/lib/error-tracking');
    await captureError('Transactional notice failed', error, { purpose });
  }
}

export function newlyCancelled(
  event: Stripe.Event,
  subscription: Stripe.Subscription
) {
  const previous = event.data.previous_attributes;
  return (
    event.livemode &&
    subscription.cancel_at_period_end &&
    previous &&
    'cancel_at_period_end' in previous &&
    previous.cancel_at_period_end === false
  );
}

export async function claimDecisionNotice(
  profileId: string,
  profile: { userId: string | null; isPublic: boolean | null },
  decision: ClaimVerificationRecord,
  at: Date
) {
  const { userId } = profile;
  if (!userId) return;
  if (decision.status === 'verified' && !profile.isPublic) {
    await onNotice('public', at, mail =>
      mail.claimPageNotice(profileId, userId, at, { purpose: 'public' })
    );
  }
  if (decision.status === 'rejected') {
    await onNotice('turned-down', at, mail =>
      mail.rejectedNotice(
        userId,
        profileId + ':' + decision.requestedAt,
        at,
        decision.artistName,
        decision.refundId ?? null
      )
    );
  }
}
