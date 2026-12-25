import 'server-only';

import { and, asc, sql as drizzleSql, eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { feedbackItems } from '@/lib/db/schema/feedback';
import { captureCriticalError } from '@/lib/error-tracking';
import { fileSummerCard } from '@/lib/ovie/summer-card-filing.server';

const REMINDER_AFTER_MS = 3 * 60 * 60 * 1000;

export async function fileSupportMailCard(
  id: string,
  text: string,
  reminder = false
): Promise<void> {
  const result = await fileSummerCard({
    idempotencyKey: `support-mail-${reminder ? 'reminder-' : ''}${id}`,
    kind: 'decision',
    product: 'jov',
    title: reminder ? 'Support email is still unanswered' : 'New support email',
    body: text,
    recommendation: 'Review the message. Approve any reply separately.',
    defaultIfSilent: 'No reply is sent.',
    defaultDecision: 'none',
    decideBy: null,
    recipient: null,
    amountUsd: null,
    preflightReceiptId: null,
    evidence: [],
    facts: [`Support message ${id}`],
  });
  if (result.outcome === 'conflict') {
    throw new Error('Support inbox card did not match the recorded message');
  }
}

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
      await db
        .update(feedbackItems)
        .set({
          context: drizzleSql`jsonb_set(
            ${feedbackItems.context},
            '{customerVoice,stages,support_reminded}',
            to_jsonb(${now.toISOString()}::text)
          )`,
          updatedAt: now,
        })
        .where(eq(feedbackItems.id, row.id));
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
