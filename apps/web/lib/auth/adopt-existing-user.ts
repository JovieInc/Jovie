import 'server-only';

import { and, eq, isNull } from 'drizzle-orm';
import { db } from '@/lib/db';
import { isUniqueViolation, unwrapPgError } from '@/lib/db/errors';
import { users } from '@/lib/db/schema/auth';
import { normalizeEmail } from '@/lib/utils/email';
import type { UserLifecycleStatus } from './user-status';

/**
 * Check if an insert error is an email uniqueness conflict and attempt
 * to adopt the existing row by updating its better_auth_user_id.
 * Returns the adopted user ID, or null if not an email conflict.
 *
 * Post-cutover: the existing row may be a Clerk-era row with clerk_id set
 * and better_auth_user_id null. We adopt it by setting better_auth_user_id
 * to the BA identity, preserving clerk_id as the rollback breadcrumb.
 *
 * Only a verified email may adopt, and only a row no other Better Auth user
 * holds: the same rule as provision.ts adoptByVerifiedEmail. Otherwise an
 * unverified sign-up, or a stale row still linked to someone else, would take
 * over that account (JOV-17551, signup-provisioning TLA-ts model).
 */
export async function tryAdoptExistingUser(
  insertError: unknown,
  email: string | null,
  emailVerified: boolean,
  betterAuthUserId: string,
  userStatus: UserLifecycleStatus
): Promise<string | null> {
  if (!email || !emailVerified) return null;
  if (!isUniqueViolation(insertError, 'users_email_unique')) return null;

  const conflictDetail = unwrapPgError(insertError).detail ?? '';
  const conflictingEmail =
    /Key \(email\)=\((.+)\) already exists\./.exec(conflictDetail)?.[1] ??
    normalizeEmail(email);

  const [adopted] = await db
    .update(users)
    .set({
      betterAuthUserId,
      userStatus,
      updatedAt: new Date(),
    })
    .where(
      and(eq(users.email, conflictingEmail), isNull(users.betterAuthUserId))
    )
    .returning({ id: users.id });

  return adopted?.id ?? null;
}
