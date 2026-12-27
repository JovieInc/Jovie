import 'server-only';
import { and, eq, gt, inArray, isNull, or } from 'drizzle-orm';
import { getExactProfileAccess } from '@/lib/auth/profile-access';
import { withDbSessionTx } from '@/lib/auth/session';
import { listEmailSubscriberExportCandidates } from '@/lib/db/queries/analytics';
import {
  emailSuppressions as blocked,
  categorySubscriptions as preferences,
} from '@/lib/db/schema/suppression';
import { buildSubscriberExportRows } from '@/lib/notifications/subscriber-export';
import { hashEmail } from '@/lib/notifications/suppression';

/** Project only presence. An unavailable or oversized export cannot be promised. */
export async function hasSubscriberExport(id: string) {
  return withDbSessionTx(async (tx, userId) => {
    const access = await getExactProfileAccess(tx, userId, id);
    if (!access.ok || access.ownerUserId !== userId) return false;
    const rows = await listEmailSubscriberExportCandidates(tx, id);
    if (!rows.length || rows.length > 10000) return false;
    const now = new Date();
    const emails = new Map(
      rows.flatMap(({ email }) =>
        email ? [[hashEmail(email), email.trim().toLowerCase()] as const] : []
      )
    );
    const hashes = [...emails.keys()];
    const suppressed = await tx
      .select({ hash: blocked.emailHash })
      .from(blocked)
      .where(
        and(
          inArray(blocked.emailHash, hashes),
          or(isNull(blocked.expiresAt), gt(blocked.expiresAt, now))
        )
      );
    const optedOut = await tx
      .select({ hash: preferences.emailHash })
      .from(preferences)
      .where(
        and(
          inArray(preferences.emailHash, hashes),
          eq(preferences.categoryKey, 'all_artists'),
          eq(preferences.subscribed, false)
        )
      );
    const excluded = new Set(
      [...suppressed, ...optedOut].map(({ hash }) => emails.get(hash) ?? '')
    );
    return buildSubscriberExportRows(rows, excluded, now).length > 0;
  }).catch(() => false);
}
