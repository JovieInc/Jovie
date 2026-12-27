import 'server-only';
import { and, eq, gt, inArray, isNull, or } from 'drizzle-orm';
import { getExactProfileAccess } from '@/lib/auth/profile-access';
import { withDbSessionTx } from '@/lib/auth/session';
import type { DbOrTransaction } from '@/lib/db';
import { listEmailSubscriberExportCandidates } from '@/lib/db/queries/analytics';
import {
  categorySubscriptions,
  emailSuppressions,
} from '@/lib/db/schema/suppression';
import { buildSubscriberExportRows } from '@/lib/notifications/subscriber-export';
import { hashEmail } from '@/lib/notifications/suppression';

/** Shared export selection. Call only after checking the profile owner. */
export async function readSubscriberExportRows(
  tx: DbOrTransaction,
  profileId: string,
  now: Date,
  selectedIds?: string[]
) {
  const rows = await listEmailSubscriberExportCandidates(
    tx,
    profileId,
    selectedIds
  );
  if (rows.length > 10000) return null;
  const emailByHash = new Map(
    rows.flatMap(row =>
      row.email
        ? [[hashEmail(row.email), row.email.trim().toLowerCase()] as const]
        : []
    )
  );
  const hashes = [...emailByHash.keys()];
  const blockedEmails = new Set<string>();
  if (hashes.length) {
    const suppressions = await tx
      .select({ emailHash: emailSuppressions.emailHash })
      .from(emailSuppressions)
      .where(
        and(
          inArray(emailSuppressions.emailHash, hashes),
          or(
            isNull(emailSuppressions.expiresAt),
            gt(emailSuppressions.expiresAt, now)
          )
        )
      );
    const optOuts = await tx
      .select({ emailHash: categorySubscriptions.emailHash })
      .from(categorySubscriptions)
      .where(
        and(
          inArray(categorySubscriptions.emailHash, hashes),
          eq(categorySubscriptions.categoryKey, 'all_artists'),
          eq(categorySubscriptions.subscribed, false)
        )
      );
    for (const row of [...suppressions, ...optOuts]) {
      const email = emailByHash.get(row.emailHash);
      if (email) blockedEmails.add(email);
    }
  }

  return buildSubscriberExportRows(
    rows,
    blockedEmails,
    now,
    selectedIds ? new Set(selectedIds) : undefined
  );
}

/** Only a count leaves the transaction, never contact details. */
export async function getExportableEmailCount(
  userId: string,
  profileId: string
) {
  return withDbSessionTx(
    async (tx, principal) => {
      if (principal !== userId) return null;
      const access = await getExactProfileAccess(tx, principal, profileId);
      if (!access.ok || access.ownerUserId !== principal) return null;
      const rows = await readSubscriberExportRows(tx, profileId, new Date());
      return rows?.length ?? null;
    },
    { clerkUserId: userId }
  ).catch(() => null);
}
