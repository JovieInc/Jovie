import { sql as drizzleSql } from 'drizzle-orm';
import {
  check,
  date,
  index,
  integer,
  pgEnum,
  pgTable,
  pgView,
  primaryKey,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const growthCostKind = pgEnum('growth_cost_kind', [
  'cash',
  'ai_compute',
  'agent_run',
  'founder_minutes',
  'commission',
]);

export const growthCosts = pgTable(
  'growth_costs',
  {
    tenant: text('tenant').notNull(),
    channelId: text('channel_id').notNull(),
    kind: growthCostKind('kind').notNull(),
    amountCents: integer('amount_cents').notNull(),
    sourceRef: text('source_ref').notNull(),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull(),
  },
  table => [
    primaryKey({ columns: [table.sourceRef, table.kind] }),
    index('growth_costs_tenant_occurred_at_idx').on(
      table.tenant,
      table.occurredAt
    ),
  ]
);

export const growthEnvelopes = pgTable(
  'growth_envelopes',
  {
    tenant: text('tenant').notNull(),
    monthlyCents: integer('monthly_cents').notNull(),
    perChannelDailyCents: integer('per_channel_daily_cents').notNull(),
    approvedBy: text('approved_by').notNull(),
    approvedAt: timestamp('approved_at', { withTimezone: true }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  table => [
    primaryKey({ columns: [table.tenant, table.approvedAt] }),
    check(
      'growth_envelopes_valid_limits',
      drizzleSql`${table.monthlyCents} >= 0 AND ${table.perChannelDailyCents} >= 0`
    ),
    check(
      'growth_envelopes_valid_expiry',
      drizzleSql`${table.expiresAt} > ${table.approvedAt}`
    ),
  ]
);

// The view keeps campaign normalization independent of registry releases.
// Consumers resolve the campaign with loopIdFromFirstTouch.
export const growthOutcomes = pgView('growth_outcomes', {
  tenant: text('tenant').notNull(),
  campaign: text('campaign').notNull(),
  day: date('day').notNull(),
  signups: integer('signups').notNull(),
  activated: integer('activated').notNull(),
  paid: integer('paid').notNull(),
})
  .with({ securityInvoker: true })
  .as(drizzleSql`
    SELECT 'jovie'::text AS tenant,
           lower(coalesce(j.first_touch ->> 'campaign', '')) AS campaign,
           (s.occurred_at AT TIME ZONE 'UTC')::date AS day,
           count(*) FILTER (WHERE s.stage = 'waitlist-join')::int AS signups,
           count(*) FILTER (WHERE s.stage = 'claimed')::int AS activated,
           count(*) FILTER (WHERE s.stage = 'paid')::int AS paid
    FROM acquisition_journey_stages s
    JOIN acquisition_journeys j ON j.id = s.acquisition_id
    WHERE s.stage IN ('waitlist-join', 'claimed', 'paid')
      AND j.consent_revoked_at IS NULL
      AND coalesce(j.first_touch ->> 'synthetic', '') <> 'true'
      AND coalesce(j.first_touch ->> 'landingPath', '') !~ '^/(dualipa|testartist|nonexistent-artist)(/|[?]|$)'
    GROUP BY 2, 3
  `);
