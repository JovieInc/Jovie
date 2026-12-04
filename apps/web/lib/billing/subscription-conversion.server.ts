import 'server-only';

import { and, eq, gt, isNull, lte, or } from 'drizzle-orm';
import { withDbSessionTx } from '@/lib/auth/session';
import { users } from '@/lib/db/schema/auth';

interface PaidInvoice {
  readonly livemode: boolean;
  readonly amount_paid: number;
  readonly status_transitions?: { readonly paid_at: number | null };
}

/** Records measurement on the canonical user without changing entitlements. */
export async function recordTrialConversion(
  appUserId: string,
  invoice: PaidInvoice,
  eventTime: Date
): Promise<void> {
  if (!invoice.livemode || !(invoice.amount_paid > 0)) return;

  const paidAtSeconds = invoice.status_transitions?.paid_at;
  const paidAt =
    paidAtSeconds == null ? eventTime : new Date(paidAtSeconds * 1000);

  await withDbSessionTx(
    tx =>
      tx
        .update(users)
        .set({ trialConvertedAt: paidAt })
        .where(
          and(
            eq(users.id, appUserId),
            isNull(users.deletedAt),
            lte(users.trialStartedAt, paidAt),
            gt(users.trialEndsAt, paidAt),
            or(
              isNull(users.trialConvertedAt),
              gt(users.trialConvertedAt, paidAt)
            )
          )
        ),
    { clerkUserId: appUserId }
  );
}
