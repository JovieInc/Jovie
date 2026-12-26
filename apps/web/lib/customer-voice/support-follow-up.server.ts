import 'server-only';

import { and, asc, sql as drizzleSql, eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { feedbackItems } from '@/lib/db/schema/feedback';
import { captureCriticalError } from '@/lib/error-tracking';
import { recordCustomerVoiceStage } from './record.server';
import { fileSupportMailCard } from './reply.server';

const REMINDER_AFTER_MS = 3 * 60 * 60 * 1000;

export async function remindUnansweredSupportMail(now = new Date()) {
  const stages = drizzleSql`${feedbackItems.context}->'customerVoice'->'stages'`;
  const cutoff = new Date(now.getTime() - REMINDER_AFTER_MS);
  const rows = await db
    .select({ id: feedbackItems.id, message: feedbackItems.message })
    .from(feedbackItems)
    .where(
      and(
        eq(feedbackItems.source, 'customer_voice_email'),
        drizzleSql`${feedbackItems.context}->'customerVoice'->>'supportMailbox' = 'true'`,
        drizzleSql`(${feedbackItems.context}->'customerVoice'->>'supportAutomated') is distinct from 'true'`,
        drizzleSql`${feedbackItems.createdAt} <= ${cutoff.toISOString()}`,
        drizzleSql`(${stages})->>'sent' is null`,
        drizzleSql`(${stages})->>'support_reminded' is null`
      )
    )
    .orderBy(asc(feedbackItems.createdAt))
    .limit(50);

  let reminded = 0;
  let failed = 0;
  for (const row of rows) {
    try {
      await fileSupportMailCard(row.id, row.message, true);
      await recordCustomerVoiceStage(row.id, 'support_reminded', {}, now);
      reminded++;
    } catch {
      failed++;
      await captureCriticalError(
        'Support mail reminder failed',
        new Error('Could not file an unanswered support message'),
        { feedbackItemId: row.id }
      );
    }
  }
  return { reminded, failed };
}
