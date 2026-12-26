import 'server-only';

import { getDashboardDataFresh } from '@/app/app/(shell)/dashboard/actions';
import type { UpgradePreview } from '@/lib/billing/upgrade-preview';
import { readCheckoutClaimState } from '@/lib/claim/checkout-claim-state.server';
import { loadOnboardingPreview } from './load-onboarding-preview.server';

export interface FinishedPage {
  readonly preview: UpgradePreview;
  /** False while the page stays private until we confirm who they are. */
  readonly live: boolean;
}

/**
 * The page setup just made (JOV-17962), or null when there is none to show:
 * setup is unfinished, or the page is private for a reason step 4 cannot
 * explain. Uses the same rule for "live" as the upgrade offer (JOV-8068).
 */
export async function loadFinishedPage(
  appUserId: string
): Promise<FinishedPage | null> {
  // Checkout can cache the private profile before approval clears the hold.
  const [claimState, { selectedProfile: profile }] = await Promise.all([
    readCheckoutClaimState(appUserId),
    getDashboardDataFresh(),
  ]);
  const live = Boolean(
    profile?.isPublic && profile.isClaimed && profile.onboardingCompletedAt
  );
  if (!live && claimState !== 'proof_pending') return null;
  const preview = await loadOnboardingPreview(profile);
  return preview ? { preview, live } : null;
}
