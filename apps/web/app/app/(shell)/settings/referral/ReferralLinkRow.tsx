import { getCachedAuth } from '@/lib/auth/cached';
import { publicEnv } from '@/lib/env-public';
import { referralStartHref } from '@/lib/growth/loop-links';
import { getOrCreateReferralCode } from '@/lib/referrals/service';
import { logger } from '@/lib/utils/logger';
import { ReferralLinkRowView } from './ReferralLinkRowView';

async function loadReferralCode(): Promise<string | null> {
  try {
    const { userId: appUserId } = await getCachedAuth();
    if (!appUserId) {
      return null;
    }

    const result = await getOrCreateReferralCode(appUserId);
    return result.code;
  } catch (error) {
    logger.error('Failed to load referral code for settings page:', error);
    return null;
  }
}

/** Streams in under the page's Suspense boundary once the code loads. */
export async function ReferralLinkRow() {
  const code = await loadReferralCode();
  const shareUrl = code
    ? referralStartHref(publicEnv.NEXT_PUBLIC_APP_URL, code)
    : null;

  return <ReferralLinkRowView shareUrl={shareUrl} />;
}
