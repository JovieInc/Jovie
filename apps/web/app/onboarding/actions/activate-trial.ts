/**
 * Trial Activation — Dedicated server action for the 14-day reverse trial.
 *
 * Called after onboarding completes. Sets plan='trial' with a 14-day window.
 * Kept separate from profile-setup.ts to maintain billing/profile separation.
 *
 * The trial gives Pro-level entitlements with caps:
 * - 250 contacts, 25 AI msgs/day, 3 pitch gens/release
 * - 50 total notification recipients (tracked in trialNotificationsSent)
 */

import { captureError } from '@/lib/error-tracking';
import 'server-only';

import { and, sql as drizzleSql, eq, isNull, or } from 'drizzle-orm';

import { PRO_TRIAL_DURATION_DAYS } from '@/lib/billing/offer-truth';
import { db } from '@/lib/db';
import { users } from '@/lib/db/schema/auth';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { logger } from '@/lib/utils/logger';

/**
 * Activate a 14-day Pro trial for a user.
 * Only activates if the user is currently on the free plan with no prior trial
 * and the account is new. An account that opened more than a day ago never gets
 * one here; the day lets a retried sign-up still start it.
 *
 * @param appUserId - The authenticated app `users.id`
 * @returns true if trial was activated, false if skipped (already on trial/paid/had trial before)
 */
export async function activateTrial(appUserId: string): Promise<boolean> {
  try {
    const now = new Date();
    const trialEndsAt = new Date(
      now.getTime() + PRO_TRIAL_DURATION_DAYS * 24 * 60 * 60 * 1000
    );

    // Null plans are legacy free rows unless the legacy paid flag is true.
    // This mirrors normalizeBillingPlan, which treats isPro=true as paid even
    // when the raw plan is null or otherwise non-paid.
    const result = await db
      .update(users)
      .set({
        plan: 'trial',
        trialStartedAt: now,
        trialEndsAt,
        trialNotificationsSent: 0,
      })
      .where(
        and(
          eq(users.id, appUserId),
          or(eq(users.plan, 'free'), isNull(users.plan)),
          or(eq(users.isPro, false), isNull(users.isPro)),
          isNull(users.trialStartedAt),
          isNull(users.trialEndsAt),
          drizzleSql`NOT EXISTS (
            SELECT 1 FROM ${creatorProfiles} AS opened
            WHERE opened.user_id = ${users.id}
              AND opened.onboarding_completed_at < NOW() - INTERVAL '1 day'
          )`
        )
      )
      .returning({ id: users.id, plan: users.plan });

    if (result.length === 0) {
      // Distinguish "user missing" (data-integrity warning) from the normal
      // skip path (paid plan or prior trial — e.g. re-running onboarding).
      const [existing] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, appUserId))
        .limit(1);

      if (!existing) {
        logger.warn('trial_activation_user_missing', { appUserId });
      } else {
        logger.info('Trial activation skipped: not eligible', { appUserId });
      }
      return false;
    }

    logger.info('Trial activated', {
      appUserId,
      trialEndsAt: trialEndsAt.toISOString(),
    });

    return true;
  } catch (error) {
    void captureError('trial_activation_failed', undefined, {
      operation: 'app/onboarding/actions/activate-trial',
    });

    logger.error('trial_activation_failed', { appUserId, error });
    return false;
  }
}
