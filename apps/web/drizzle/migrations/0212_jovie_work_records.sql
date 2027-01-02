CREATE TABLE IF NOT EXISTS "jovie_work_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"creator_profile_id" uuid NOT NULL,
	"work_item_id" text NOT NULL,
	"revision" integer NOT NULL,
	"title" text NOT NULL,
	"step_status" text NOT NULL,
	"why" text NOT NULL,
	"approval_item_id" uuid,
	"before" jsonb,
	"after" jsonb,
	"measure_due_at" timestamp with time zone,
	"win_proof" jsonb,
	"result" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "jovie_work_records_revision_check" CHECK ("jovie_work_records"."revision" > 0),
	CONSTRAINT "jovie_work_records_step_status_check" CHECK ("jovie_work_records"."step_status" IN ('done', 'failed', 'blocked')),
	CONSTRAINT "jovie_work_records_result_check" CHECK ("jovie_work_records"."result" IN ('win', 'changed', 'no_change', 'worse', 'waiting', 'cant_tell')),
	CONSTRAINT "jovie_work_records_measured_check" CHECK ("jovie_work_records"."result" IN ('waiting', 'cant_tell') OR ("jovie_work_records"."step_status" = 'done' AND "jovie_work_records"."before" IS NOT NULL AND "jovie_work_records"."after" IS NOT NULL)),
	CONSTRAINT "jovie_work_records_waiting_check" CHECK ("jovie_work_records"."result" <> 'waiting' OR "jovie_work_records"."measure_due_at" IS NOT NULL),
	CONSTRAINT "jovie_work_records_win_check" CHECK ("jovie_work_records"."result" <> 'win' OR "jovie_work_records"."win_proof" IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE "jovie_work_records" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "jovie_work_records" ADD CONSTRAINT "jovie_work_records_creator_profile_id_creator_profiles_id_fk" FOREIGN KEY ("creator_profile_id") REFERENCES "public"."creator_profiles"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "jovie_work_records_revision_unique" ON "jovie_work_records" USING btree ("creator_profile_id","work_item_id","revision");--> statement-breakpoint
ALTER TABLE "jovie_work_records" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "jovie_work_records_private_read" ON "jovie_work_records";--> statement-breakpoint
CREATE POLICY "jovie_work_records_private_read" ON "jovie_work_records" FOR SELECT
  USING (can_manage_private_creator_profile(creator_profile_id));--> statement-breakpoint
DROP POLICY IF EXISTS "jovie_work_records_system_all" ON "jovie_work_records";--> statement-breakpoint
CREATE POLICY "jovie_work_records_system_all" ON "jovie_work_records" FOR ALL
  USING (is_system_rls_session()) WITH CHECK (is_system_rls_session());--> statement-breakpoint
DROP POLICY IF EXISTS "jovie_work_records_owner_bridge" ON "jovie_work_records";--> statement-breakpoint
CREATE POLICY "jovie_work_records_owner_bridge" ON "jovie_work_records" FOR ALL
  USING (is_rls_session_unset() AND is_rls_table_owner('jovie_work_records'))
  WITH CHECK (is_rls_session_unset() AND is_rls_table_owner('jovie_work_records'));--> statement-breakpoint

-- Append only. A correction is a new revision. Rows leave only when their
-- artist profile is deleted.
CREATE OR REPLACE FUNCTION enforce_jovie_work_record_append_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' AND NOT EXISTS (
    SELECT 1 FROM creator_profiles p WHERE p.id = OLD.creator_profile_id
  ) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'jovie work records are append only';
END;
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS "jovie_work_records_append_only" ON "jovie_work_records";--> statement-breakpoint
CREATE TRIGGER "jovie_work_records_append_only"
  BEFORE UPDATE OR DELETE ON "jovie_work_records"
  FOR EACH ROW EXECUTE FUNCTION enforce_jovie_work_record_append_only();
