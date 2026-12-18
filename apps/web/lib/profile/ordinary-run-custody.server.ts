import 'server-only';

import { sql as drizzleSql } from 'drizzle-orm';
import { effectiveIsAdmin } from '@/lib/admin/effective-admin';
import type { DbOrTransaction } from '@/lib/db';
import { isTestProfileOwnerEmail } from '@/lib/utils/email';
import {
  ORDINARY_RUN_PUBLICATION_KEY,
  ORDINARY_RUN_PUBLICATION_OWNER,
} from './ordinary-run-publication';

const publicationMinutes = 15;

type BoundRun = {
  leaseId: string;
  runId: string;
  appUserId: string;
  providerId: string;
  profileId: string;
  handle: string;
};

export async function readOrdinaryRunPublicationBinding(
  tx: DbOrTransaction,
  input: BoundRun
) {
  const { rows } = await tx.execute<{
    email: string;
    publicUntilMs: number;
  }>(drizzleSql`
    select l.email, floor(extract(epoch from least(
      l.expires_at at time zone 'UTC',
      statement_timestamp() + ${publicationMinutes} * interval '1 minute'
    )) * 1000)::double precision as "publicUntilMs"
    from creator_profiles
    join users on users.id = creator_profiles.user_id
    join ba_users on ba_users.id = users.better_auth_user_id
    join test_account_leases l on l.email = users.email
    where l.id = ${input.leaseId}
      and l.run_id = ${input.runId}
      and l.owner = ${ORDINARY_RUN_PUBLICATION_OWNER}
      and l.purpose = 'walk'
      and l.closed_at is null
      and l.released_at is null
      and l.expires_at > (statement_timestamp() at time zone 'UTC')
      and users.created_at >= l.created_at
      and users.id = ${input.appUserId}
      and users.account_class = 'internal'
      and users.deleted_at is null
      and not (${effectiveIsAdmin})
      and ba_users.id = ${input.providerId}
      and ba_users.email_verified = true
      and lower(ba_users.email) = l.email
      and creator_profiles.id = ${input.profileId}
      and creator_profiles.created_at >= users.created_at
      and creator_profiles.username_normalized = ${input.handle}
      and creator_profiles.is_public = false
      and not coalesce(creator_profiles.settings ? ${ORDINARY_RUN_PUBLICATION_KEY}, false)
    for update of creator_profiles, users, ba_users, l
  `);
  const row = rows[0];
  return row && isTestProfileOwnerEmail(row.email)
    ? { ...input, publicUntilMs: row.publicUntilMs, state: 'active' as const }
    : null;
}
