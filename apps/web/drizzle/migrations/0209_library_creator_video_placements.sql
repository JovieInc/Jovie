CREATE TABLE IF NOT EXISTS "creator_video_placement_imports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"creator_profile_id" uuid NOT NULL,
	"source" text NOT NULL,
	"source_format" text NOT NULL,
	"observed_at" timestamp with time zone NOT NULL,
	"row_count" integer NOT NULL,
	"imported_row_count" integer NOT NULL,
	"unmatched_row_count" integer NOT NULL,
	"rejected_row_count" integer NOT NULL,
	"imported_by_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "creator_video_placement_imports_source_check" CHECK ("creator_video_placement_imports"."source" = 'thematic'),
	CONSTRAINT "creator_video_placement_imports_format_check" CHECK ("creator_video_placement_imports"."source_format" = 'csv')
);
--> statement-breakpoint
ALTER TABLE "creator_video_placement_imports" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "creator_video_placement_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"creator_profile_id" uuid NOT NULL,
	"placement_id" uuid NOT NULL,
	"import_id" uuid NOT NULL,
	"source" text NOT NULL,
	"observed_at" timestamp with time zone NOT NULL,
	"view_count" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "creator_video_placement_snapshots_view_count_check" CHECK ("creator_video_placement_snapshots"."view_count" IS NULL OR "creator_video_placement_snapshots"."view_count" >= 0)
);
--> statement-breakpoint
ALTER TABLE "creator_video_placement_snapshots" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "creator_video_placements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"creator_profile_id" uuid NOT NULL,
	"recording_id" uuid NOT NULL,
	"platform" text NOT NULL,
	"platform_video_id" text NOT NULL,
	"video_url" text NOT NULL,
	"video_title" text,
	"channel_id" text,
	"channel_name" text,
	"published_at" timestamp with time zone,
	"source" text NOT NULL,
	"source_song_title" text NOT NULL,
	"availability" text DEFAULT 'available' NOT NULL,
	"first_observed_at" timestamp with time zone NOT NULL,
	"last_observed_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "creator_video_placements_platform_check" CHECK ("creator_video_placements"."platform" = 'youtube'),
	CONSTRAINT "creator_video_placements_availability_check" CHECK ("creator_video_placements"."availability" IN ('available', 'unavailable'))
);
--> statement-breakpoint
ALTER TABLE "creator_video_placements" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "creator_video_placement_imports" ADD CONSTRAINT "creator_video_placement_imports_creator_profile_id_creator_profiles_id_fk" FOREIGN KEY ("creator_profile_id") REFERENCES "public"."creator_profiles"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "creator_video_placement_snapshots" ADD CONSTRAINT "creator_video_placement_snapshots_creator_profile_id_creator_profiles_id_fk" FOREIGN KEY ("creator_profile_id") REFERENCES "public"."creator_profiles"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "creator_video_placement_snapshots" ADD CONSTRAINT "creator_video_placement_snapshots_placement_id_creator_video_placements_id_fk" FOREIGN KEY ("placement_id") REFERENCES "public"."creator_video_placements"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "creator_video_placement_snapshots" ADD CONSTRAINT "creator_video_placement_snapshots_import_id_creator_video_placement_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."creator_video_placement_imports"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "creator_video_placements" ADD CONSTRAINT "creator_video_placements_creator_profile_id_creator_profiles_id_fk" FOREIGN KEY ("creator_profile_id") REFERENCES "public"."creator_profiles"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "creator_video_placements" ADD CONSTRAINT "creator_video_placements_recording_id_discog_recordings_id_fk" FOREIGN KEY ("recording_id") REFERENCES "public"."discog_recordings"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "creator_video_placement_imports_profile_idx" ON "creator_video_placement_imports" USING btree ("creator_profile_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "creator_video_placement_snapshots_observation_unique" ON "creator_video_placement_snapshots" USING btree ("placement_id","source","observed_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "creator_video_placement_snapshots_profile_idx" ON "creator_video_placement_snapshots" USING btree ("creator_profile_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "creator_video_placements_identity_unique" ON "creator_video_placements" USING btree ("creator_profile_id","recording_id","platform","platform_video_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "creator_video_placements_recording_idx" ON "creator_video_placements" USING btree ("creator_profile_id","recording_id");--> statement-breakpoint
ALTER TABLE "creator_video_placement_imports" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "creator_video_placement_imports_private_access" ON "creator_video_placement_imports";--> statement-breakpoint
CREATE POLICY "creator_video_placement_imports_private_access" ON "creator_video_placement_imports" FOR ALL
  USING (can_manage_private_creator_profile(creator_profile_id))
  WITH CHECK (can_manage_private_creator_profile(creator_profile_id));--> statement-breakpoint
DROP POLICY IF EXISTS "creator_video_placement_imports_system_all" ON "creator_video_placement_imports";--> statement-breakpoint
CREATE POLICY "creator_video_placement_imports_system_all" ON "creator_video_placement_imports" FOR ALL
  USING (is_system_rls_session()) WITH CHECK (is_system_rls_session());--> statement-breakpoint
DROP POLICY IF EXISTS "creator_video_placement_imports_owner_bridge" ON "creator_video_placement_imports";--> statement-breakpoint
CREATE POLICY "creator_video_placement_imports_owner_bridge" ON "creator_video_placement_imports" FOR ALL
  USING (is_rls_session_unset() AND is_rls_table_owner('creator_video_placement_imports'))
  WITH CHECK (is_rls_session_unset() AND is_rls_table_owner('creator_video_placement_imports'));
--> statement-breakpoint
ALTER TABLE "creator_video_placements" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "creator_video_placements_private_access" ON "creator_video_placements";--> statement-breakpoint
CREATE POLICY "creator_video_placements_private_access" ON "creator_video_placements" FOR ALL
  USING (can_manage_private_creator_profile(creator_profile_id))
  WITH CHECK (can_manage_private_creator_profile(creator_profile_id));--> statement-breakpoint
DROP POLICY IF EXISTS "creator_video_placements_system_all" ON "creator_video_placements";--> statement-breakpoint
CREATE POLICY "creator_video_placements_system_all" ON "creator_video_placements" FOR ALL
  USING (is_system_rls_session()) WITH CHECK (is_system_rls_session());--> statement-breakpoint
DROP POLICY IF EXISTS "creator_video_placements_owner_bridge" ON "creator_video_placements";--> statement-breakpoint
CREATE POLICY "creator_video_placements_owner_bridge" ON "creator_video_placements" FOR ALL
  USING (is_rls_session_unset() AND is_rls_table_owner('creator_video_placements'))
  WITH CHECK (is_rls_session_unset() AND is_rls_table_owner('creator_video_placements'));
--> statement-breakpoint
ALTER TABLE "creator_video_placement_snapshots" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "creator_video_placement_snapshots_private_access" ON "creator_video_placement_snapshots";--> statement-breakpoint
CREATE POLICY "creator_video_placement_snapshots_private_access" ON "creator_video_placement_snapshots" FOR ALL
  USING (can_manage_private_creator_profile(creator_profile_id))
  WITH CHECK (can_manage_private_creator_profile(creator_profile_id));--> statement-breakpoint
DROP POLICY IF EXISTS "creator_video_placement_snapshots_system_all" ON "creator_video_placement_snapshots";--> statement-breakpoint
CREATE POLICY "creator_video_placement_snapshots_system_all" ON "creator_video_placement_snapshots" FOR ALL
  USING (is_system_rls_session()) WITH CHECK (is_system_rls_session());--> statement-breakpoint
DROP POLICY IF EXISTS "creator_video_placement_snapshots_owner_bridge" ON "creator_video_placement_snapshots";--> statement-breakpoint
CREATE POLICY "creator_video_placement_snapshots_owner_bridge" ON "creator_video_placement_snapshots" FOR ALL
  USING (is_rls_session_unset() AND is_rls_table_owner('creator_video_placement_snapshots'))
  WITH CHECK (is_rls_session_unset() AND is_rls_table_owner('creator_video_placement_snapshots'));
