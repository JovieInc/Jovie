// The subpath, not the package root: this expression is built when the
// module loads, and many unit suites replace the root 'drizzle-orm' module
// with a partial mock that has no `sql`.
import { sql as drizzleSql } from 'drizzle-orm/sql';
import { users } from '@/lib/db/schema/auth';

/**
 * Admin authority as Postgres sees it (B13).
 *
 * `users.is_admin` alone is not authority: a time-boxed admin grant on a
 * test fixture sets `admin_expires_at`, and an ended grant stops counting
 * the moment it ends, even before the cleanup job clears the role. Every
 * real admin has `admin_expires_at` NULL and reads exactly as before.
 *
 * Read admin through this expression, never through `users.isAdmin`
 * directly; `lib/admin/effective-admin.test.ts` fails the build on a raw
 * read. Both columns are `timestamp` without time zone holding UTC, so the
 * comparison uses UTC wall time.
 */
export const effectiveIsAdmin =
  drizzleSql<boolean>`(${users.isAdmin} AND (${users.adminExpiresAt} IS NULL OR ${users.adminExpiresAt} > (now() AT TIME ZONE 'UTC')))`.mapWith(
    Boolean
  );
