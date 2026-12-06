ALTER TYPE "public"."library_entity_type" ADD VALUE IF NOT EXISTS 'photo' AFTER 'provider_placement';--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "library_photo_verdicts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"creator_profile_id" uuid NOT NULL,
	"client_asset_key" text NOT NULL,
	"verdict" text NOT NULL,
	"decided_at" timestamp with time zone NOT NULL,
	"cull" jsonb NOT NULL,
	"edit" jsonb NOT NULL,
	"viewed_original" boolean NOT NULL,
	"dwell_ms" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "library_photo_verdicts_creator_fk" FOREIGN KEY ("creator_profile_id") REFERENCES "public"."creator_profiles"("id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "library_photo_verdicts_key_check" CHECK ("library_photo_verdicts"."client_asset_key" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "library_photo_verdicts_value_check" CHECK ("library_photo_verdicts"."verdict" IN ('keep', 'pass', 'undo')),
	CONSTRAINT "library_photo_verdicts_dwell_check" CHECK ("library_photo_verdicts"."dwell_ms" >= 0)
);
--> statement-breakpoint
ALTER TABLE "library_photo_verdicts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "library_photos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"creator_profile_id" uuid NOT NULL,
	"edited_sha256" text NOT NULL,
	"metadata" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "library_photos_creator_profile_id_creator_profiles_id_fk" FOREIGN KEY ("creator_profile_id") REFERENCES "public"."creator_profiles"("id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "library_photos_edited_sha_check" CHECK ("library_photos"."edited_sha256" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "library_photos" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "library_photo_verdicts_creator_event_unique" ON "library_photo_verdicts" USING btree ("creator_profile_id","client_asset_key","decided_at");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "library_photos_creator_edited_sha_unique" ON "library_photos" USING btree ("creator_profile_id","edited_sha256");--> statement-breakpoint
-- Existing rows already satisfy the narrower check, so avoid a table scan.
-- squawk-ignore ban-drop-constraint
ALTER TABLE "version_stacks" DROP CONSTRAINT IF EXISTS "version_stacks_work_type_check";--> statement-breakpoint
ALTER TABLE "version_stacks" ADD CONSTRAINT "version_stacks_work_type_check" CHECK ("version_stacks"."work_type"::text IN ('release', 'recording', 'photo')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "library_photos" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "library_photos_private_access" ON "library_photos";--> statement-breakpoint
CREATE POLICY "library_photos_private_access" ON "library_photos" FOR ALL
  USING (can_manage_private_creator_profile(creator_profile_id))
  WITH CHECK (can_manage_private_creator_profile(creator_profile_id));--> statement-breakpoint
DROP POLICY IF EXISTS "library_photos_system_all" ON "library_photos";--> statement-breakpoint
CREATE POLICY "library_photos_system_all" ON "library_photos" FOR ALL
  USING (is_system_rls_session()) WITH CHECK (is_system_rls_session());
--> statement-breakpoint
ALTER TABLE "library_photo_verdicts" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "library_photo_verdicts_private_access" ON "library_photo_verdicts";--> statement-breakpoint
CREATE POLICY "library_photo_verdicts_private_access" ON "library_photo_verdicts" FOR ALL
  USING (can_manage_private_creator_profile(creator_profile_id))
  WITH CHECK (can_manage_private_creator_profile(creator_profile_id));--> statement-breakpoint
DROP POLICY IF EXISTS "library_photo_verdicts_system_all" ON "library_photo_verdicts";--> statement-breakpoint
CREATE POLICY "library_photo_verdicts_system_all" ON "library_photo_verdicts" FOR ALL
  USING (is_system_rls_session()) WITH CHECK (is_system_rls_session());
