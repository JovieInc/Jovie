import 'server-only';

import { eq } from 'drizzle-orm';
import { effectiveIsAdmin } from '@/lib/admin/effective-admin';
import type { DbOrTransaction } from '@/lib/db';
import { users } from '@/lib/db/schema/auth';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { ONBOARDING_FIRST_VALUE_DEFINITION } from '@/lib/onboarding/first-value';
import {
  isOnboardingMetricWindowOpen,
  onboardingMetricCohort,
  onboardingValueIdentity,
} from '@/lib/onboarding/first-value.server';
import { trackServerEventTx } from '@/lib/server-analytics';

/**
 * The owner has real eligible work and a durable source action. Commit this
 * receipt with the handoff, once per owner/profile. This is server-offered
 * readiness, not proof that a browser rendered it or the creator saw it.
 */
export async function recordOnboardingFirstActionReady(
  tx: DbOrTransaction,
  input: { readonly userId: string; readonly profileId: string }
): Promise<void> {
  const [actor] = await tx
    .select({
      completedAt: creatorProfiles.onboardingCompletedAt,
      email: users.email,
      accountClass: users.accountClass,
      isAdmin: effectiveIsAdmin,
    })
    .from(users)
    .innerJoin(creatorProfiles, eq(creatorProfiles.id, input.profileId))
    .where(eq(users.id, input.userId))
    .limit(1);
  if (!actor || !isOnboardingMetricWindowOpen(actor.completedAt)) return;

  await trackServerEventTx(
    tx,
    'funnel_step',
    {
      funnel_id: 'artist_signup',
      step: 'first_action_ready',
      outcome: 'reached',
      surface: 'server',
      cohort: onboardingMetricCohort(actor),
      value_definition: ONBOARDING_FIRST_VALUE_DEFINITION,
      source_kind: 'release',
      artifact_kind: 'creator_document',
      readiness: 'server_offered',
    },
    {
      eventIdentity: `onboarding:first-action-ready:v1:${onboardingValueIdentity(input.userId, input.profileId)}`,
    }
  );
}
