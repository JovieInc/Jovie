import { neon } from '@neondatabase/serverless';
import {
  isPrivateLaunchFixtureHandle,
  PRIVATE_LAUNCH_FIXTURE,
} from '@/lib/synthetic/private-launch-fixture.ts';
import {
  ORDINARY_RUN_PUBLICATION_ALLOWED_SQL,
  ORDINARY_RUN_PUBLICATION_SCOPE_SQL,
  SIGNUP_WALK_SCOPE_SQL,
} from './ordinary-run-publication';
import { isPublicProfilePublished } from './public-profile-access';

import {
  shouldHideTestProfileFromDirectUrl,
  TEST_PROFILE_DIRECT_URL_EXEMPT_SETTING,
} from './test-profile-policy';

/**
 * One fresh storage read of a handle's publication (JOV-8629 §6.2), shaped for
 * the proxy hot path: a single Neon HTTP query with a hard timeout, no Drizzle,
 * no pool and no function hop. Throws on storage failure or timeout so callers
 * fail closed.
 */
export const PUBLICATION_READ_TIMEOUT_MS = 1_500;

export async function readProfilePublished(
  username: string,
  {
    databaseUrl = process.env.DATABASE_URL,
    timeoutMs = PUBLICATION_READ_TIMEOUT_MS,
    denyRunScoped = false,
  }: {
    databaseUrl?: string;
    timeoutMs?: number;
    denyRunScoped?: boolean;
  } = {}
): Promise<boolean> {
  if (isPrivateLaunchFixtureHandle(username)) return false;
  if (!databaseUrl) throw new Error('DATABASE_URL is not configured');
  const sql = neon(databaseUrl, {
    fetchOptions: { signal: AbortSignal.timeout(timeoutMs) },
  });
  const rows = (await sql.query(
    `select creator_profiles.id,
       creator_profiles.is_public,
       users.email as owner_email,
       creator_profiles.settings -> '${TEST_PROFILE_DIRECT_URL_EXEMPT_SETTING}' = 'true'::jsonb as exempt,
       ${SIGNUP_WALK_SCOPE_SQL} as signup_walk,
       ${ORDINARY_RUN_PUBLICATION_ALLOWED_SQL} as run_allowed,
       ${ORDINARY_RUN_PUBLICATION_SCOPE_SQL} as run_scoped
     from creator_profiles
     left join users on users.id = creator_profiles.user_id
     where creator_profiles.username_normalized = $1 limit 1`,
    [username]
  )) as Array<{
    id: string;
    is_public: unknown;
    owner_email: string | null;
    exempt: boolean | null;
    signup_walk: boolean;
    run_allowed: boolean;
    run_scoped: boolean;
  }>;
  return (
    rows[0]?.id !== PRIVATE_LAUNCH_FIXTURE.profileId &&
    rows[0]?.run_allowed === true &&
    (!denyRunScoped || rows[0].run_scoped === false) &&
    isPublicProfilePublished(rows[0].is_public) &&
    (rows[0].signup_walk === true ||
      !shouldHideTestProfileFromDirectUrl({
        handle: username,
        ownerEmail: rows[0].owner_email,
        settings: { [TEST_PROFILE_DIRECT_URL_EXEMPT_SETTING]: rows[0].exempt },
      }))
  );
}
