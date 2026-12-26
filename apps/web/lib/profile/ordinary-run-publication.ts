export const ORDINARY_RUN_PUBLICATION_OWNER = 'launch-pass';
export const ORDINARY_RUN_PUBLICATION_KEY = 'ordinaryRunPublication';

const sql = String.raw;
const binding = sql`creator_profiles.settings -> '${ORDINARY_RUN_PUBLICATION_KEY}'`;
const leaseScope = sql`l.owner = '${ORDINARY_RUN_PUBLICATION_OWNER}' and l.purpose = 'walk'`;

export const ORDINARY_RUN_MEMBERSHIP_SQL = sql`
  ${leaseScope}
  and l.email = users.email
  and users.account_class = 'internal'
  and users.deleted_at is null
  and users.created_at >= l.created_at
  and creator_profiles.created_at >= users.created_at
  and ${binding} ->> 'leaseId' = l.id::text
  and ${binding} ->> 'runId' = l.run_id
  and ${binding} ->> 'appUserId' = users.id::text
  and ${binding} ->> 'providerId' = users.better_auth_user_id
  and ${binding} ->> 'profileId' = creator_profiles.id::text
  and ${binding} ->> 'handle' = creator_profiles.username_normalized
`;

const leaseActive = sql`
  l.closed_at is null and l.released_at is null
  and l.expires_at > (statement_timestamp() at time zone 'UTC')
`;

export const ORDINARY_RUN_LEASE_ACTIVE_SQL = sql`
  ${leaseActive}
  and case when jsonb_typeof(${binding} -> 'publicUntilMs') = 'number'
    then (${binding} ->> 'publicUntilMs')::numeric > extract(epoch from statement_timestamp()) * 1000
    else false
  end
`;

const launchPassScope = sql`(
  coalesce(creator_profiles.settings ? '${ORDINARY_RUN_PUBLICATION_KEY}', false)
  or exists (
    select 1 from test_account_leases l
    where ${leaseScope} and l.email = lower(users.email)
  )
)`;

// Scope survives release and expiry. It never grants publication on its own.
const signupOwner = sql`l.owner = 'signup-admission'`;
export const SIGNUP_WALK_SCOPE_SQL = sql`exists (
  select 1 from test_account_leases l
  where ${signupOwner} and l.email = lower(users.email)
)`;

export const ORDINARY_RUN_PUBLICATION_SCOPE_SQL = sql`(
  ${launchPassScope} or ${SIGNUP_WALK_SCOPE_SQL}
)`;

export const ORDINARY_RUN_PUBLICATION_ALLOWED_SQL = sql`(
  case when ${SIGNUP_WALK_SCOPE_SQL}
    then not ${launchPassScope} and exists (
      select 1 from test_account_leases l
      where ${signupOwner} and l.purpose = 'walk'
        and l.run_id ~ '^signup-([0-9]+)-(390|1440)$'
        and l.email = users.email
        and users.account_class = 'internal' and users.is_admin is false
        and users.deleted_at is null
        and users.created_at > l.created_at
        and creator_profiles.created_at > l.created_at
        and ${leaseActive}
    )
    when ${launchPassScope}
    then exists (
      select 1 from test_account_leases l
      where ${ORDINARY_RUN_MEMBERSHIP_SQL}
        and ${ORDINARY_RUN_LEASE_ACTIVE_SQL}
        and ${binding} ->> 'state' = 'active'
    )
    else true
  end
)`;
