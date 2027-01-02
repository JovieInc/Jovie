import 'server-only';

import { and, eq } from 'drizzle-orm';
import { internalAccountSql } from '@/lib/accounts/internal-account';
import { db } from '@/lib/db';
import { adminAuditLog } from '@/lib/db/schema/admin';
import { users } from '@/lib/db/schema/auth';
import { takeDownSmartLink } from './store';

/**
 * Take down one link for the Jovie team account that made it. Customer
 * accounts can't: a link is shared by everyone who pasted that song, so one
 * maker removing it would break it for the rest.
 */
export async function takeDownInternalSmartLink(input: {
  readonly code: string;
  readonly userId: string;
}): Promise<boolean> {
  const [internal] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.id, input.userId), internalAccountSql()))
    .limit(1);
  if (!internal) return false;

  const takedown = await takeDownSmartLink(input.code, input.userId);
  if (!takedown) return false;
  // A repeat changes nothing, and must not log an empty undo record.
  if (takedown.removedProviders.length > 0) {
    await db.insert(adminAuditLog).values({
      adminUserId: input.userId,
      action: 'smart_link_takedown',
      metadata: { ...takedown },
    });
  }
  return true;
}
