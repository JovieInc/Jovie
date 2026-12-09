DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
                 WHERE t.typname = 'growth_cost_kind' AND n.nspname = 'public') THEN
    CREATE TYPE "public"."growth_cost_kind" AS ENUM('cash', 'ai_compute', 'agent_run', 'founder_minutes', 'commission');
  END IF;
END $$;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "growth_costs" (
	"tenant" text NOT NULL,
	"channel_id" text NOT NULL,
	"kind" "growth_cost_kind" NOT NULL,
	"amount_cents" integer NOT NULL,
	"source_ref" text NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	CONSTRAINT "growth_costs_source_ref_kind_pk" PRIMARY KEY("source_ref","kind")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "growth_envelopes" (
	"tenant" text NOT NULL,
	"monthly_cents" integer NOT NULL,
	"per_channel_daily_cents" integer NOT NULL,
	"approved_by" text NOT NULL,
	"approved_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "growth_envelopes_tenant_approved_at_pk" PRIMARY KEY("tenant","approved_at"),
	CONSTRAINT "growth_envelopes_valid_limits" CHECK ("growth_envelopes"."monthly_cents" >= 0 AND "growth_envelopes"."per_channel_daily_cents" >= 0),
	CONSTRAINT "growth_envelopes_valid_expiry" CHECK ("growth_envelopes"."expires_at" > "growth_envelopes"."approved_at")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "growth_costs_tenant_occurred_at_idx" ON "growth_costs" USING btree ("tenant","occurred_at");--> statement-breakpoint
CREATE OR REPLACE VIEW "public"."growth_outcomes" WITH (security_invoker = true) AS (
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
  );
--> statement-breakpoint
CREATE OR REPLACE FUNCTION prevent_growth_cost_mutation()
RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  RAISE EXCEPTION 'growth costs are append-only' USING ERRCODE = '55000';
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE TRIGGER growth_costs_immutable
  BEFORE UPDATE OR DELETE ON growth_costs
  FOR EACH ROW EXECUTE FUNCTION prevent_growth_cost_mutation();
--> statement-breakpoint
CREATE OR REPLACE TRIGGER growth_costs_no_truncate
  BEFORE TRUNCATE ON growth_costs
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_growth_cost_mutation();
--> statement-breakpoint
INSERT INTO growth_envelopes (
  tenant, monthly_cents, per_channel_daily_cents, approved_by, approved_at, expires_at
) VALUES (
  'jovie', 15000, 500, 'Tim', '2026-12-05 00:00:00+00', '2027-01-04 00:00:00+00'
)
ON CONFLICT (tenant, approved_at) DO NOTHING;
