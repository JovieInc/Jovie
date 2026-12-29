import 'server-only';

import { sql as drizzleSql } from 'drizzle-orm';
import { BASE_URL } from '@/constants/domains';
import { APP_ROUTES } from '@/constants/routes';
import { db } from '@/lib/db';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { sendSlackMessage } from '@/lib/notifications/providers/slack';
import { isProofReminderDue, PROOF_REVIEW_MS } from './artist-proof';
import { persistClaimChange } from './claim-record-store.server';
import {
  CLAIM_VERIFICATION_SETTINGS_KEY,
  readClaimVerification,
} from './claim-verification';

const TIME = new Intl.DateTimeFormat('en-US', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'America/Los_Angeles',
});

/**
 * Reminds Tim once per proof, while the 24-hour promise can still be kept. A
 * reminder that did not go out is tried again on the next run.
 */
export async function remindClaimProofReviews(
  now = new Date()
): Promise<{ reminded: number }> {
  const claim = drizzleSql`${creatorProfiles.settings}->${CLAIM_VERIFICATION_SETTINGS_KEY}`;
  const rows = await db
    .select({
      profileId: creatorProfiles.id,
      handle: creatorProfiles.usernameNormalized,
      settings: creatorProfiles.settings,
    })
    .from(creatorProfiles)
    .where(
      drizzleSql`${claim}->>'status' = 'pending_verification' AND ${claim}->>'proofSentAt' IS NOT NULL AND ${claim}->>'proofReminderFor' IS DISTINCT FROM ${claim}->>'proofSentAt'`
    );

  let reminded = 0;
  const failures: unknown[] = [];
  for (const { profileId, handle, settings } of rows) {
    try {
      const record = readClaimVerification(settings);
      if (!record?.proofSentAt || !isProofReminderDue(record, now)) continue;
      const proofSentAt = record.proofSentAt;
      const due = new Date(Date.parse(proofSentAt) + PROOF_REVIEW_MS);
      const late = due.getTime() <= now.getTime();
      const inbox = `${BASE_URL}${APP_ROUTES.ADMIN_INBOX}`;
      const result = await sendSlackMessage({
        text: late
          ? `The review for @${handle} was due ${TIME.format(due)} Pacific. Review it now: ${inbox}`
          : `@${handle} sent proof for their artist claim. Decide by ${TIME.format(due)} Pacific: ${inbox}`,
      });
      if (result.status !== 'sent') {
        throw new Error(
          `Claim review reminder not sent: ${result.error ?? result.detail ?? result.status}`
        );
      }
      await persistClaimChange({
        profileId,
        expected: record,
        actorId: 'claim-proof-reminder',
        change: current =>
          current.status === 'pending_verification' &&
          current.proofSentAt === proofSentAt
            ? { ...current, proofReminderFor: proofSentAt }
            : null,
      });
      reminded += 1;
    } catch (error) {
      failures.push(error);
    }
  }
  // The frequent cron captures a failed subjob and alerts once per pass.
  // Unmarked proofs stay eligible for its next run.
  if (failures.length === 1) throw failures[0];
  if (failures.length > 1) {
    throw new AggregateError(
      failures,
      `${failures.length} claim reminders failed`
    );
  }
  return { reminded };
}
