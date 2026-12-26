import { sql as drizzleSql, lt, type SQL } from 'drizzle-orm';
import { notificationSubscriptions } from '@/lib/db/schema/analytics';
import { sqlTimestamp } from '@/lib/db/sql-helpers';

export function expiredSubscriptionCondition(cutoffDate: Date): SQL {
  const sub = notificationSubscriptions;
  const staleActivity = drizzleSql`GREATEST(
    ${sub.confirmationSentAt}, ${sub.emailOtpLastSentAt}, ${sub.emailOtpExpiresAt},
    ${sub.unsubscribedAt}, ${sub.artistEmailOptOutAt}
  ) < ${sqlTimestamp(cutoffDate)}`;
  const staleRevocation = drizzleSql`${sub.unsubscribedAt} IS NOT NULL
    AND (${sub.confirmedAt} IS NULL OR ${sub.confirmedAt} < ${sub.unsubscribedAt})`;
  const unansweredChallenge = drizzleSql`${sub.unsubscribedAt} IS NULL
    AND ${sub.confirmedAt} IS NULL AND ${sub.channel} = 'email'
    AND (
      (${sub.confirmationToken} IS NOT NULL AND ${sub.confirmationSentAt} IS NOT NULL)
      OR (${sub.emailOtpHash} IS NOT NULL AND ${sub.emailOtpLastSentAt} IS NOT NULL
        AND ${sub.emailOtpExpiresAt} IS NOT NULL)
    )`;
  const preservesExportRevocations = drizzleSql`(
    (${sub.unsubscribedAt} IS NULL AND ${sub.artistEmailOptOutAt} IS NULL)
    OR NOT EXISTS (
      SELECT 1 FROM ${sub} AS sibling
      WHERE sibling.creator_profile_id = ${sub.creatorProfileId}
        AND sibling.id <> ${sub.id}
        AND sibling.channel = 'email'
        AND lower(trim(sibling.email)) = lower(trim(${sub.email}))
    )
  )`;
  return drizzleSql`${lt(sub.createdAt, cutoffDate)}
    AND ${staleActivity}
    AND ${sub.smsConsentAt} IS NULL
    AND (${sub.artistEmailOptInAt} IS NULL OR ${sub.artistEmailOptInAt} <= ${sub.artistEmailOptOutAt})
    AND ((${staleRevocation}) OR (${unansweredChallenge}))
    AND ${preservesExportRevocations}`;
}
