DO $$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'asset_version_event_type') THEN
		CREATE TYPE "public"."asset_version_event_type" AS ENUM('master_marked');
	END IF;
	IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'asset_version_origin') THEN
		CREATE TYPE "public"."asset_version_origin" AS ENUM('recorded', 'generated', 'reference');
	END IF;
	IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'asset_version_role') THEN
		CREATE TYPE "public"."asset_version_role" AS ENUM('master', 'mix', 'stem', 'instrumental', 'acapella', 'edit', 'artwork', 'video', 'document', 'other');
	END IF;
END $$;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "version_stacks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"creator_profile_id" uuid NOT NULL,
	"work_type" "library_entity_type" NOT NULL,
	"work_id" text NOT NULL,
	"master_version_id" uuid,
	"master_release_id" uuid,
	"master_marked_by" uuid,
	"master_marked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "version_stacks_work_type_check" CHECK ("version_stacks"."work_type" IN ('release', 'recording')),
	CONSTRAINT "version_stacks_master_scope_check" CHECK ("version_stacks"."master_version_id" IS NULL OR ("version_stacks"."master_marked_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "asset_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"creator_profile_id" uuid NOT NULL,
	"stack_id" uuid NOT NULL,
	"version_number" integer NOT NULL,
	"role" "asset_version_role" NOT NULL,
	"stem_label" text,
	"parent_version_id" uuid,
	"origin" "asset_version_origin" NOT NULL,
	"checksum_sha256" text NOT NULL,
	"storage_key" text NOT NULL,
	"storage_url" text NOT NULL,
	"file_name" text NOT NULL,
	"mime_type" text NOT NULL,
	"size_bytes" bigint NOT NULL,
	"duration_ms" integer,
	"loudness_lufs" numeric(5, 2),
	"peaks_ref" text,
	"consent_evidence" jsonb,
	"license_evidence" jsonb,
	"author_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "asset_versions_version_check" CHECK ("asset_versions"."version_number" > 0),
	CONSTRAINT "asset_versions_checksum_check" CHECK ("asset_versions"."checksum_sha256" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "asset_versions_size_check" CHECK ("asset_versions"."size_bytes" > 0),
	CONSTRAINT "asset_versions_duration_check" CHECK ("asset_versions"."duration_ms" IS NULL OR "asset_versions"."duration_ms" > 0),
	CONSTRAINT "asset_versions_stem_label_check" CHECK (("asset_versions"."role" = 'stem') = ("asset_versions"."stem_label" IS NOT NULL) AND ("asset_versions"."stem_label" IS NULL OR char_length("asset_versions"."stem_label") BETWEEN 1 AND 64)),
	CONSTRAINT "asset_versions_parent_check" CHECK ("asset_versions"."parent_version_id" IS NULL OR "asset_versions"."parent_version_id" <> "asset_versions"."id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "asset_version_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"creator_profile_id" uuid NOT NULL,
	"stack_id" uuid NOT NULL,
	"version_id" uuid,
	"event_type" "asset_version_event_type" NOT NULL,
	"actor_user_id" uuid,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "version_stacks" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "asset_versions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "asset_version_events" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "asset_versions_stack_version_unique" ON "asset_versions" USING btree ("stack_id","version_number");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "asset_versions_stack_id_unique" ON "asset_versions" USING btree ("stack_id","id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "asset_versions_storage_key_unique" ON "asset_versions" USING btree ("storage_key");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "version_stacks_work_unique" ON "version_stacks" USING btree ("creator_profile_id","work_type","work_id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "version_stacks_profile_id_unique" ON "version_stacks" USING btree ("creator_profile_id","id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "asset_version_events_stack_created_idx" ON "asset_version_events" USING btree ("stack_id","created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "asset_versions_stack_parent_idx" ON "asset_versions" USING btree ("stack_id","parent_version_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "asset_versions_stack_checksum_idx" ON "asset_versions" USING btree ("stack_id","checksum_sha256");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "asset_versions_profile_created_idx" ON "asset_versions" USING btree ("creator_profile_id","created_at");
--> statement-breakpoint
ALTER TABLE "asset_version_events" ADD CONSTRAINT "asset_version_events_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "asset_version_events" ADD CONSTRAINT "asset_version_events_stack_owner_fk" FOREIGN KEY ("creator_profile_id","stack_id") REFERENCES "public"."version_stacks"("creator_profile_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "asset_version_events" ADD CONSTRAINT "asset_version_events_version_same_stack_fk" FOREIGN KEY ("stack_id","version_id") REFERENCES "public"."asset_versions"("stack_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "asset_versions" ADD CONSTRAINT "asset_versions_author_user_id_users_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "asset_versions" ADD CONSTRAINT "asset_versions_stack_owner_fk" FOREIGN KEY ("creator_profile_id","stack_id") REFERENCES "public"."version_stacks"("creator_profile_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "asset_versions" ADD CONSTRAINT "asset_versions_parent_same_stack_fk" FOREIGN KEY ("stack_id","parent_version_id") REFERENCES "public"."asset_versions"("stack_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "version_stacks" ADD CONSTRAINT "version_stacks_creator_profile_id_creator_profiles_id_fk" FOREIGN KEY ("creator_profile_id") REFERENCES "public"."creator_profiles"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "version_stacks" ADD CONSTRAINT "version_stacks_master_release_id_discog_releases_id_fk" FOREIGN KEY ("master_release_id") REFERENCES "public"."discog_releases"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "version_stacks" ADD CONSTRAINT "version_stacks_master_marked_by_users_id_fk" FOREIGN KEY ("master_marked_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "version_stacks" ADD CONSTRAINT "version_stacks_master_version_fk" FOREIGN KEY ("id","master_version_id") REFERENCES "public"."asset_versions"("stack_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint

-- Version stacks are private creator data. FORCE RLS prevents table-owner
-- bypass; policies mirror the library content graph (0096): exact creator
-- access, system jobs, and the unset-session owner bridge for existing server
-- callers.
ALTER TABLE "version_stacks" FORCE ROW LEVEL SECURITY;
ALTER TABLE "asset_versions" FORCE ROW LEVEL SECURITY;
ALTER TABLE "asset_version_events" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

CREATE POLICY "version_stacks_private_access" ON "version_stacks" FOR ALL
  USING (can_manage_private_creator_profile(creator_profile_id))
  WITH CHECK (can_manage_private_creator_profile(creator_profile_id));
CREATE POLICY "version_stacks_system_all" ON "version_stacks" FOR ALL
  USING (is_system_rls_session()) WITH CHECK (is_system_rls_session());
CREATE POLICY "version_stacks_owner_bridge" ON "version_stacks" FOR ALL
  USING (is_rls_session_unset() AND is_rls_table_owner('version_stacks'))
  WITH CHECK (is_rls_session_unset() AND is_rls_table_owner('version_stacks'));
--> statement-breakpoint

CREATE POLICY "asset_versions_private_access" ON "asset_versions" FOR ALL
  USING (can_manage_private_creator_profile(creator_profile_id))
  WITH CHECK (can_manage_private_creator_profile(creator_profile_id));
CREATE POLICY "asset_versions_system_all" ON "asset_versions" FOR ALL
  USING (is_system_rls_session()) WITH CHECK (is_system_rls_session());
CREATE POLICY "asset_versions_owner_bridge" ON "asset_versions" FOR ALL
  USING (is_rls_session_unset() AND is_rls_table_owner('asset_versions'))
  WITH CHECK (is_rls_session_unset() AND is_rls_table_owner('asset_versions'));
--> statement-breakpoint

CREATE POLICY "asset_version_events_private_access" ON "asset_version_events" FOR ALL
  USING (can_manage_private_creator_profile(creator_profile_id))
  WITH CHECK (can_manage_private_creator_profile(creator_profile_id));
CREATE POLICY "asset_version_events_system_all" ON "asset_version_events" FOR ALL
  USING (is_system_rls_session()) WITH CHECK (is_system_rls_session());
CREATE POLICY "asset_version_events_owner_bridge" ON "asset_version_events" FOR ALL
  USING (is_rls_session_unset() AND is_rls_table_owner('asset_version_events'))
  WITH CHECK (is_rls_session_unset() AND is_rls_table_owner('asset_version_events'));
--> statement-breakpoint

-- Version bytes are immutable. A row binds one storage key and checksum
-- forever; replacing a file appends a new version. The only permitted change
-- is the author reference clearing when that user is deleted (FK SET NULL).
-- Deletes happen only through the stack cascade.
CREATE OR REPLACE FUNCTION enforce_asset_version_immutable()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF NOT EXISTS (
      SELECT 1 FROM version_stacks s WHERE s.id = OLD.stack_id
    ) THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'asset versions are append-only';
  END IF;
  IF NEW.author_user_id IS NULL
    AND (to_jsonb(NEW) - 'author_user_id') = (to_jsonb(OLD) - 'author_user_id')
  THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'asset version bytes are immutable';
END;
$$;
--> statement-breakpoint

CREATE TRIGGER asset_version_immutable_guard
  BEFORE UPDATE OR DELETE ON asset_versions
  FOR EACH ROW EXECUTE FUNCTION enforce_asset_version_immutable();
--> statement-breakpoint

-- Stems hang one level below a version: a parent must be a top-level,
-- non-stem version that already exists in the same stack.
CREATE OR REPLACE FUNCTION enforce_asset_version_parent()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.parent_version_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM asset_versions p
    WHERE p.id = NEW.parent_version_id
      AND p.stack_id = NEW.stack_id
      AND p.parent_version_id IS NULL
      AND p.role <> 'stem'::asset_version_role
  ) THEN
    RAISE EXCEPTION 'asset version parent must be a top-level version in the same stack';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint

CREATE TRIGGER asset_version_parent_guard
  BEFORE INSERT ON asset_versions
  FOR EACH ROW EXECUTE FUNCTION enforce_asset_version_parent();
--> statement-breakpoint

-- A stack's work identity never changes, and only a top-level audio version
-- of the same stack can be its release-scoped master.
CREATE OR REPLACE FUNCTION enforce_version_stack_integrity()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.creator_profile_id IS DISTINCT FROM OLD.creator_profile_id
    OR NEW.work_type IS DISTINCT FROM OLD.work_type
    OR NEW.work_id IS DISTINCT FROM OLD.work_id
    OR NEW.created_at IS DISTINCT FROM OLD.created_at
  THEN
    RAISE EXCEPTION 'version stack identity is immutable';
  END IF;
  IF NEW.master_version_id IS NOT NULL
    AND NEW.master_version_id IS DISTINCT FROM OLD.master_version_id
    AND NOT EXISTS (
      SELECT 1 FROM asset_versions v
      WHERE v.id = NEW.master_version_id
        AND v.stack_id = NEW.id
        AND v.parent_version_id IS NULL
        AND v.role IN (
          'master'::asset_version_role,
          'mix'::asset_version_role,
          'edit'::asset_version_role,
          'instrumental'::asset_version_role,
          'acapella'::asset_version_role
        )
    )
  THEN
    RAISE EXCEPTION 'master must be a top-level audio version of this stack';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint

CREATE TRIGGER version_stack_integrity_guard
  BEFORE UPDATE ON version_stacks
  FOR EACH ROW EXECUTE FUNCTION enforce_version_stack_integrity();
--> statement-breakpoint

-- Every master mark is audited by the database itself, including direct SQL.
-- A release-row deletion clearing master_release_id (FK SET NULL) is not a
-- mark and records nothing.
CREATE OR REPLACE FUNCTION record_asset_version_master_event()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_actor_user_id uuid;
  v_release_status text;
BEGIN
  IF NEW.master_version_id IS NULL OR NEW.master_release_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF NEW.master_version_id IS NOT DISTINCT FROM OLD.master_version_id
    AND NEW.master_release_id IS NOT DISTINCT FROM OLD.master_release_id
  THEN
    RETURN NEW;
  END IF;
  v_actor_user_id := COALESCE(current_app_user_uuid(), NEW.master_marked_by);
  IF v_actor_user_id IS NULL AND NOT is_system_rls_session() THEN
    RAISE EXCEPTION 'asset version master change actor is required';
  END IF;
  SELECT r.status INTO v_release_status
  FROM discog_releases r
  WHERE r.id = NEW.master_release_id;

  INSERT INTO asset_version_events (
    creator_profile_id,
    stack_id,
    version_id,
    event_type,
    actor_user_id,
    payload
  ) VALUES (
    NEW.creator_profile_id,
    NEW.id,
    NEW.master_version_id,
    'master_marked'::asset_version_event_type,
    v_actor_user_id,
    jsonb_build_object(
      'previousVersionId', OLD.master_version_id,
      'previousReleaseId', OLD.master_release_id,
      'releaseId', NEW.master_release_id,
      'releaseStatus', v_release_status,
      'source', 'version_stacks_master_trigger'
    )
  );
  RETURN NEW;
END;
$$;
--> statement-breakpoint

CREATE TRIGGER asset_version_master_event
  AFTER UPDATE OF master_version_id, master_release_id ON version_stacks
  FOR EACH ROW EXECUTE FUNCTION record_asset_version_master_event();
--> statement-breakpoint

-- Master audit history is append-only. Rows leave only with their stack, and
-- the actor reference may clear when that user is deleted (FK SET NULL).
CREATE OR REPLACE FUNCTION enforce_asset_version_event_immutable()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF NOT EXISTS (
      SELECT 1 FROM version_stacks s WHERE s.id = OLD.stack_id
    ) THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'asset version events are immutable';
  END IF;
  IF NEW.actor_user_id IS NULL
    AND (to_jsonb(NEW) - 'actor_user_id') = (to_jsonb(OLD) - 'actor_user_id')
  THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'asset version events are immutable';
END;
$$;
--> statement-breakpoint

CREATE TRIGGER asset_version_event_immutable_guard
  BEFORE UPDATE OR DELETE ON asset_version_events
  FOR EACH ROW EXECUTE FUNCTION enforce_asset_version_event_immutable();
