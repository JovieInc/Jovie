import 'server-only';

import {
  and,
  sql as drizzleSql,
  eq,
  gt,
  isNotNull,
  isNull,
  lte,
  ne,
  or,
} from 'drizzle-orm';
import { z } from 'zod';
import { LEGAL_ENTITY_NAME } from '@/constants/app';
import { OFFER } from '@/lib/billing/offer/offer';
import type { DbOrTransaction } from '@/lib/db';
import { users } from '@/lib/db/schema/auth';
import { ingestionJobs } from '@/lib/db/schema/ingestion';
import { sendStreamEmail } from '@/lib/email/gateway';
import { getTrialReminderEmail } from '@/lib/email/templates/trial-reminder';
import { withSystemIngestionSession } from '@/lib/ingestion/session';
import { summerCardId } from '@/lib/ovie/summer-card-digest';
import {
  type SummerCard,
  summerCardInputSchema,
} from '@/lib/ovie/summer-cards';
import {
  getSummerCard,
  submitSummerCard,
} from '@/lib/ovie/summer-cards.server';
import { buildUnsubscribeUrl } from '@/lib/recovery/email';

export const TRIAL_REMINDER_JOB = 'send_trial_reminder';
const APPROVAL_REQUEST_ID = 'jov-16047-trial-reminders-v1';
const APPROVAL_CARD_ID = summerCardId(APPROVAL_REQUEST_ID);
const PREVIEWS_URL =
  'https://linear.app/jovie/issue/JOV-16047#comment-f8efbd2e';
const DAY_MS = 24 * 60 * 60 * 1000;
const payloadSchema = z.object({
  userId: z.string().uuid(),
  day: z.literal(OFFER.trial.reminderDays),
});

function isApproved(card: SummerCard | null): boolean {
  return (
    card?.kind === 'outbound' &&
    card.status === 'approved' &&
    card.resolution === 'founder'
  );
}

function eligibleTrial(day: number, now: Date) {
  const cutoff = new Date(now.getTime() - day * DAY_MS);
  const windowStart = new Date(cutoff.getTime() - DAY_MS);
  return and(
    eq(users.plan, 'trial'),
    eq(users.userStatus, 'active'),
    or(ne(users.isPro, true), isNull(users.isPro)),
    isNull(users.trialConvertedAt),
    isNull(users.deletedAt),
    isNull(users.outboundSuppressedAt),
    isNotNull(users.email),
    gt(users.trialEndsAt, now),
    gt(users.trialStartedAt, windowStart),
    lte(users.trialStartedAt, cutoff)
  );
}

export async function enqueueDueTrialReminders(
  tx: DbOrTransaction,
  now = new Date()
) {
  if (!OFFER.trial.enabled) return { queued: 0 };
  const card = await getSummerCard(APPROVAL_CARD_ID);
  if (!card && process.env.VERCEL_ENV === 'production') {
    const result = await submitSummerCard(
      summerCardInputSchema.parse({
        idempotencyKey: APPROVAL_REQUEST_ID,
        kind: 'outbound',
        product: 'jov',
        title: 'Approve the first live upgrade reminders',
        body: 'Review both email screenshots in the linked Linear comment. Approval enables both templates for eligible recipients.',
        facts: [
          `One email per eligible account on days ${OFFER.trial.reminderDays.join(' and ')}.`,
        ],
        recommendation: 'Approve both reminders for eligible recipients.',
        defaultIfSilent: 'Keep both reminder emails off.',
        defaultDecision: 'none',
        evidence: [PREVIEWS_URL],
      })
    );
    if (result.outcome === 'conflict') {
      throw new Error('Reminder approval card conflicts with an existing card');
    }
  }
  if (!isApproved(card)) return { queued: 0 };
  let queued = 0;
  for (const day of OFFER.trial.reminderDays) {
    const dedupKey = drizzleSql<string>`${TRIAL_REMINDER_JOB} || ':' || ${users.id} || ':' || ${String(day)}`;
    const candidates = await tx
      .select({ userId: users.id, dedupKey })
      .from(users)
      .where(
        and(
          eligibleTrial(day, now),
          drizzleSql`not exists (select 1 from ${ingestionJobs} where ${ingestionJobs.dedupKey} = ${dedupKey})`
        )
      )
      .orderBy(users.trialStartedAt, users.id)
      .limit(100);
    if (candidates.length === 0) continue;

    const jobs = await tx
      .insert(ingestionJobs)
      .values(
        candidates.map(({ userId, dedupKey }) => ({
          jobType: TRIAL_REMINDER_JOB,
          payload: { userId, day },
          runAt: now,
          dedupKey,
        }))
      )
      .onConflictDoNothing()
      .returning({ id: ingestionJobs.id });
    queued += jobs.length;
  }
  return { queued };
}

export function trialReminderJob() {
  return withSystemIngestionSession(enqueueDueTrialReminders);
}

export async function processTrialReminder(
  tx: DbOrTransaction,
  payload: unknown
) {
  const { userId, day } = payloadSchema.parse(payload);
  if (
    !OFFER.trial.enabled ||
    !isApproved(await getSummerCard(APPROVAL_CARD_ID))
  )
    return;
  const [recipient] = await tx
    .select({ email: users.email })
    .from(users)
    .where(and(eq(users.id, userId), eligibleTrial(day, new Date())))
    .limit(1);
  if (!recipient?.email) return;

  const mailingAddress = process.env.LEGAL_MAILING_ADDRESS?.trim();
  const unsubscribeUrl = buildUnsubscribeUrl(recipient.email);
  if (!mailingAddress || !unsubscribeUrl) {
    throw new Error('Reminder postal address or unsubscribe link unavailable');
  }
  const email = getTrialReminderEmail(day, {
    unsubscribeUrl,
    postalAddress: `${LEGAL_ENTITY_NAME}, ${mailingAddress}`,
  });
  const result = await sendStreamEmail({
    ...email,
    stream: 'lifecycle',
    purpose: 'trial-reminder',
    consent: { basis: 'account-relationship' },
    approval: { cardId: APPROVAL_CARD_ID },
    to: recipient.email,
    idempotencyKey: `${TRIAL_REMINDER_JOB}:${userId}:${day}`,
    headers: {
      'List-Unsubscribe': `<${unsubscribeUrl}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
  });

  if (
    result.status === 'sent' ||
    (result.status === 'skipped' && result.code === 'suppressed')
  )
    return;
  throw new Error(
    `Reminder gateway outcome: ${result.status === 'error' ? 'error' : result.code}`
  );
}
