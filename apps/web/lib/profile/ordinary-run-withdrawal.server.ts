import 'server-only';

import { sql as drizzleSql } from 'drizzle-orm';
import { invalidateProfileCache } from '@/lib/cache/profile';
import type { DbOrTransaction } from '@/lib/db';
import { runAtomicDbOperation } from '@/lib/db/legacy-transaction';
import {
  ORDINARY_RUN_LEASE_ACTIVE_SQL,
  ORDINARY_RUN_MEMBERSHIP_SQL,
  ORDINARY_RUN_PUBLICATION_KEY,
} from './ordinary-run-publication';

const key = ORDINARY_RUN_PUBLICATION_KEY;
const state = drizzleSql.raw(
  `creator_profiles.settings -> '${key}' ->> 'state'`
);
const membership = drizzleSql.raw(ORDINARY_RUN_MEMBERSHIP_SQL);
const active = drizzleSql.raw(ORDINARY_RUN_LEASE_ACTIVE_SQL);
const batchSize = 10;
const system = {
  actorId: 'ordinary-run-publication-withdrawal',
  system: true,
  retry: 'never',
} as const;

type PendingInvalidation = {
  id: string;
  handle: string;
  userId: string;
  leaseId: string;
  runId: string;
};

export async function withdrawExpiredOrdinaryRunProfiles(tx: DbOrTransaction) {
  const withdrawn = await tx.execute<{ id: string }>(drizzleSql`
    with expired as (
      select creator_profiles.id
      from creator_profiles
      join users on users.id = creator_profiles.user_id
      join test_account_leases l on ${membership}
      where ${state} = 'active' and not (${active})
      order by creator_profiles.id
      limit ${batchSize}
      for update of creator_profiles, users, l skip locked
    )
    update creator_profiles
    set is_public = false,
        settings = jsonb_set(settings, array[${key}, 'state'], '"withdrawn"'::jsonb)
          - 'testProfileDirectUrlExempt' || '{"searchable":false}'::jsonb,
        updated_at = statement_timestamp() at time zone 'UTC'
    from expired
    where creator_profiles.id = expired.id
    returning creator_profiles.id
  `);
  return withdrawn.rows.length;
}

export async function readOrdinaryRunInvalidations(tx: DbOrTransaction) {
  const { rows } = await tx.execute<PendingInvalidation>(drizzleSql`
    select creator_profiles.id, creator_profiles.username_normalized as handle,
      users.id as "userId", l.id as "leaseId", l.run_id as "runId"
    from creator_profiles
    join users on users.id = creator_profiles.user_id
    join test_account_leases l on ${membership}
    where ${state} = 'withdrawn'
    order by creator_profiles.updated_at, creator_profiles.id
    limit ${batchSize}
  `);
  return rows;
}

export async function completeOrdinaryRunInvalidation(
  tx: DbOrTransaction,
  row: PendingInvalidation
) {
  const { rows } = await tx.execute<{ id: string }>(drizzleSql`
    update creator_profiles
    set settings = jsonb_set(settings, array[${key}, 'state'], '"settled"'::jsonb)
    where id = ${row.id}
      and user_id = ${row.userId}
      and username_normalized = ${row.handle}
      and settings -> ${key} ->> 'leaseId' = ${row.leaseId}
      and settings -> ${key} ->> 'runId' = ${row.runId}
      and ${state} = 'withdrawn'
    returning id
  `);
  return rows.length === 1;
}

export async function reconcileOrdinaryRunPublications() {
  const withdrawn = await runAtomicDbOperation(
    withdrawExpiredOrdinaryRunProfiles,
    system
  );
  const pending = await runAtomicDbOperation(
    readOrdinaryRunInvalidations,
    system
  );
  let settled = 0;
  for (const row of pending) {
    await invalidateProfileCache(row.handle, null, {
      privacyChanged: true,
      retryOnEdgeFailure: true,
    });
    if (
      await runAtomicDbOperation(
        tx => completeOrdinaryRunInvalidation(tx, row),
        system
      )
    )
      settled++;
  }
  return { withdrawn, settled };
}
