import type postgres from 'postgres';
import { expect, it } from 'vitest';
import {
  ORDINARY_RUN_PUBLICATION_ALLOWED_SQL,
  ORDINARY_RUN_PUBLICATION_SCOPE_SQL,
  SIGNUP_WALK_SCOPE_SQL,
} from '@/lib/profile/ordinary-run-publication';

export function registerSignupWalkCertification(
  getClient: () => ReturnType<typeof postgres>
) {
  it.each([
    '390',
    '1440',
    'private',
    'released',
    'closed',
    'expired',
    'owner',
    'purpose',
    'run',
    'email',
    'older user',
    'older profile',
    'admin',
    'external',
    'deleted',
    'no lease',
  ])('checks the direct-only signup lease in Postgres (%s)', async scenario => {
    const sql = getClient();
    const [row] = await sql`
      with fixture as (select ${scenario}::text as kind, statement_timestamp() at time zone 'UTC' as t),
      users as (
        select 'walk@example.com' as email, 'u' as id, 'auth' as better_auth_user_id,
          kind = 'admin' as is_admin, case when kind = 'deleted' then t end as deleted_at,
          case when kind = 'external' then 'customer' else 'internal' end as account_class,
          case when kind = 'older user' then t - interval '2 days' else t end as created_at
        from fixture
      ), creator_profiles as (
        select 'p' as id, 'walkartist' as username_normalized, '{}'::jsonb as settings,
          kind <> 'private' as is_public,
          case when kind = 'older profile' then t - interval '2 days' else t end as created_at
        from fixture
      ), test_account_leases as (
        select 'lease' as id, case when kind = 'email' then 'other@example.com' else 'walk@example.com' end as email,
          case when kind = 'owner' then 'other' else 'signup-admission' end as owner,
          case when kind = 'purpose' then 'seed' else 'walk' end as purpose,
          case kind when 'run' then 'signup-1-390-extra' when '1440' then 'signup-1-1440' else 'signup-1-390' end as run_id,
          t - interval '1 day' as created_at, case when kind = 'expired' then t else t + interval '1 day' end as expires_at,
          case when kind = 'released' then t end as released_at, case when kind = 'closed' then t end as closed_at
        from fixture where kind <> 'no lease'
      )
      select is_public and ${sql.unsafe(SIGNUP_WALK_SCOPE_SQL)}
          and ${sql.unsafe(ORDINARY_RUN_PUBLICATION_ALLOWED_SQL)} as direct,
        not ${sql.unsafe(ORDINARY_RUN_PUBLICATION_SCOPE_SQL)} as outside_scope
      from users cross join creator_profiles
    `;
    expect(row?.direct).toBe(['390', '1440'].includes(scenario));
    expect(row?.outside_scope).toBe(
      ['owner', 'email', 'no lease'].includes(scenario)
    );
  });
}
