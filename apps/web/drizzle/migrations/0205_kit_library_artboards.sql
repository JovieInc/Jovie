-- JOV-17677: kits, kit elements, kept shots and kit artboards in Work.
-- Rollback: apps/web/drizzle/rollbacks/0205_kit_library_artboards.down.sql
ALTER TYPE "public"."library_entity_type" ADD VALUE IF NOT EXISTS 'kit' AFTER 'photo';
--> statement-breakpoint
ALTER TYPE "public"."library_entity_type" ADD VALUE IF NOT EXISTS 'kit_element' AFTER 'kit';
--> statement-breakpoint
ALTER TYPE "public"."library_entity_type" ADD VALUE IF NOT EXISTS 'kept_shot' AFTER 'kit_element';
--> statement-breakpoint
DO $$ BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'kit_element_type') THEN
		CREATE TYPE "public"."kit_element_type" AS ENUM('model', 'outfit', 'prop', 'location', 'style', 'retouch', 'brand');
	END IF;
END $$;
--> statement-breakpoint
DO $$ BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'kit_import_purpose') THEN
		CREATE TYPE "public"."kit_import_purpose" AS ENUM('model', 'outfit', 'prop', 'location', 'style', 'avoid');
	END IF;
END $$;
--> statement-breakpoint
DO $$ BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'kit_purpose_source') THEN
		CREATE TYPE "public"."kit_purpose_source" AS ENUM('auto', 'person');
	END IF;
END $$;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "kept_shot_kit_versions" (
	"creator_profile_id" uuid NOT NULL,
	"kept_shot_id" uuid NOT NULL,
	"element_version_id" uuid NOT NULL,
	CONSTRAINT "kept_shot_kit_versions_pk" PRIMARY KEY("kept_shot_id","element_version_id")
);
--> statement-breakpoint
ALTER TABLE "kept_shot_kit_versions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "kept_shots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"creator_profile_id" uuid NOT NULL,
	"kit_id" uuid NOT NULL,
	"stack_id" uuid NOT NULL,
	"asset_version_id" uuid NOT NULL,
	"provenance" jsonb NOT NULL,
	"kept_by" uuid,
	"kept_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "kept_shots" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "kit_artboard_revisions" (
	"artboard_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"parent_revision" integer,
	"restored_from" integer,
	"operation" jsonb,
	"state" jsonb NOT NULL,
	"actor_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "kit_artboard_revisions_pk" PRIMARY KEY("artboard_id","revision"),
	CONSTRAINT "kit_artboard_revisions_revision_check" CHECK ("kit_artboard_revisions"."revision" > 0),
	CONSTRAINT "kit_artboard_revisions_parent_check" CHECK (("kit_artboard_revisions"."revision" = 1 AND "kit_artboard_revisions"."parent_revision" IS NULL) OR "kit_artboard_revisions"."parent_revision" = "kit_artboard_revisions"."revision" - 1)
);
--> statement-breakpoint
ALTER TABLE "kit_artboard_revisions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "kit_artboards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"creator_profile_id" uuid NOT NULL,
	"kit_id" uuid NOT NULL,
	"head_revision" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "kit_artboards_head_check" CHECK ("kit_artboards"."head_revision" > 0)
);
--> statement-breakpoint
ALTER TABLE "kit_artboards" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "kit_element_versions" (
	"asset_version_id" uuid PRIMARY KEY NOT NULL,
	"creator_profile_id" uuid NOT NULL,
	"element_id" uuid NOT NULL,
	"stack_id" uuid NOT NULL,
	"version_number" integer NOT NULL,
	"manifest" jsonb NOT NULL,
	"manifest_sha256" text NOT NULL,
	"source_kept_shot_id" uuid,
	"locked_at" timestamp with time zone NOT NULL,
	"locked_by" uuid,
	CONSTRAINT "kit_element_versions_version_check" CHECK ("kit_element_versions"."version_number" > 0),
	CONSTRAINT "kit_element_versions_sha_check" CHECK ("kit_element_versions"."manifest_sha256" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
ALTER TABLE "kit_element_versions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "kit_elements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"creator_profile_id" uuid NOT NULL,
	"name" text NOT NULL,
	"element_type" "kit_element_type" NOT NULL,
	"import_purpose" "kit_import_purpose" NOT NULL,
	"purpose_source" "kit_purpose_source" DEFAULT 'auto' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "kit_elements_name_check" CHECK (char_length("kit_elements"."name") BETWEEN 1 AND 120)
);
--> statement-breakpoint
ALTER TABLE "kit_elements" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "kit_pins" (
	"creator_profile_id" uuid NOT NULL,
	"kit_id" uuid NOT NULL,
	"element_id" uuid NOT NULL,
	"element_version_id" uuid NOT NULL,
	"pinned_by" uuid,
	"pinned_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "kit_pins_pk" PRIMARY KEY("kit_id","element_id")
);
--> statement-breakpoint
ALTER TABLE "kit_pins" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "kits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"creator_profile_id" uuid NOT NULL,
	"name" text NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "kits_name_check" CHECK (char_length("kits"."name") BETWEEN 1 AND 120)
);
--> statement-breakpoint
ALTER TABLE "kits" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "kept_shot_kit_versions_version_idx" ON "kept_shot_kit_versions" USING btree ("element_version_id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "kept_shots_profile_id_unique" ON "kept_shots" USING btree ("creator_profile_id","id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "kept_shots_asset_version_unique" ON "kept_shots" USING btree ("asset_version_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "kept_shots_kit_kept_idx" ON "kept_shots" USING btree ("kit_id","kept_at");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "kit_artboards_kit_unique" ON "kit_artboards" USING btree ("creator_profile_id","kit_id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "kit_element_versions_element_version_unique" ON "kit_element_versions" USING btree ("element_id","version_number");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "kit_element_versions_element_id_unique" ON "kit_element_versions" USING btree ("element_id","asset_version_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "kit_element_versions_profile_idx" ON "kit_element_versions" USING btree ("creator_profile_id","element_id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "kit_elements_profile_id_unique" ON "kit_elements" USING btree ("creator_profile_id","id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "kit_pins_version_idx" ON "kit_pins" USING btree ("element_version_id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "kits_profile_id_unique" ON "kits" USING btree ("creator_profile_id","id");
--> statement-breakpoint
ALTER TABLE "kept_shot_kit_versions" ADD CONSTRAINT "kept_shot_kit_versions_version_fk" FOREIGN KEY ("element_version_id") REFERENCES "public"."kit_element_versions"("asset_version_id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "kept_shot_kit_versions" ADD CONSTRAINT "kept_shot_kit_versions_shot_fk" FOREIGN KEY ("creator_profile_id","kept_shot_id") REFERENCES "public"."kept_shots"("creator_profile_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "kept_shots" ADD CONSTRAINT "kept_shots_kept_by_users_id_fk" FOREIGN KEY ("kept_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "kept_shots" ADD CONSTRAINT "kept_shots_kit_fk" FOREIGN KEY ("creator_profile_id","kit_id") REFERENCES "public"."kits"("creator_profile_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "kept_shots" ADD CONSTRAINT "kept_shots_asset_fk" FOREIGN KEY ("stack_id","asset_version_id") REFERENCES "public"."asset_versions"("stack_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "kept_shots" ADD CONSTRAINT "kept_shots_stack_owner_fk" FOREIGN KEY ("creator_profile_id","stack_id") REFERENCES "public"."version_stacks"("creator_profile_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "kit_artboard_revisions" ADD CONSTRAINT "kit_artboard_revisions_artboard_id_kit_artboards_id_fk" FOREIGN KEY ("artboard_id") REFERENCES "public"."kit_artboards"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "kit_artboard_revisions" ADD CONSTRAINT "kit_artboard_revisions_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "kit_artboards" ADD CONSTRAINT "kit_artboards_kit_fk" FOREIGN KEY ("creator_profile_id","kit_id") REFERENCES "public"."kits"("creator_profile_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "kit_element_versions" ADD CONSTRAINT "kit_element_versions_locked_by_users_id_fk" FOREIGN KEY ("locked_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "kit_element_versions" ADD CONSTRAINT "kit_element_versions_element_fk" FOREIGN KEY ("creator_profile_id","element_id") REFERENCES "public"."kit_elements"("creator_profile_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "kit_element_versions" ADD CONSTRAINT "kit_element_versions_asset_fk" FOREIGN KEY ("stack_id","asset_version_id") REFERENCES "public"."asset_versions"("stack_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "kit_element_versions" ADD CONSTRAINT "kit_element_versions_stack_owner_fk" FOREIGN KEY ("creator_profile_id","stack_id") REFERENCES "public"."version_stacks"("creator_profile_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "kit_elements" ADD CONSTRAINT "kit_elements_creator_profile_id_creator_profiles_id_fk" FOREIGN KEY ("creator_profile_id") REFERENCES "public"."creator_profiles"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "kit_pins" ADD CONSTRAINT "kit_pins_pinned_by_users_id_fk" FOREIGN KEY ("pinned_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "kit_pins" ADD CONSTRAINT "kit_pins_kit_fk" FOREIGN KEY ("creator_profile_id","kit_id") REFERENCES "public"."kits"("creator_profile_id","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "kit_pins" ADD CONSTRAINT "kit_pins_version_same_element_fk" FOREIGN KEY ("element_id","element_version_id") REFERENCES "public"."kit_element_versions"("element_id","asset_version_id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "kits" ADD CONSTRAINT "kits_creator_profile_id_creator_profiles_id_fk" FOREIGN KEY ("creator_profile_id") REFERENCES "public"."creator_profiles"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "kits" ADD CONSTRAINT "kits_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
-- Existing rows already satisfy the wider check, so avoid a table scan.
-- squawk-ignore ban-drop-constraint
ALTER TABLE "version_stacks" DROP CONSTRAINT IF EXISTS "version_stacks_work_type_check";
--> statement-breakpoint
ALTER TABLE "version_stacks" ADD CONSTRAINT "version_stacks_work_type_check" CHECK ("version_stacks"."work_type"::text IN ('release', 'recording', 'photo', 'kit_element', 'kept_shot')) NOT VALID;
--> statement-breakpoint
ALTER TABLE "kits" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "kits_private_access" ON "kits";--> statement-breakpoint
CREATE POLICY "kits_private_access" ON "kits" FOR ALL
  USING (can_manage_private_creator_profile(creator_profile_id))
  WITH CHECK (can_manage_private_creator_profile(creator_profile_id));--> statement-breakpoint
DROP POLICY IF EXISTS "kits_system_all" ON "kits";--> statement-breakpoint
CREATE POLICY "kits_system_all" ON "kits" FOR ALL
  USING (is_system_rls_session()) WITH CHECK (is_system_rls_session());
--> statement-breakpoint
ALTER TABLE "kit_elements" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "kit_elements_private_access" ON "kit_elements";--> statement-breakpoint
CREATE POLICY "kit_elements_private_access" ON "kit_elements" FOR ALL
  USING (can_manage_private_creator_profile(creator_profile_id))
  WITH CHECK (can_manage_private_creator_profile(creator_profile_id));--> statement-breakpoint
DROP POLICY IF EXISTS "kit_elements_system_all" ON "kit_elements";--> statement-breakpoint
CREATE POLICY "kit_elements_system_all" ON "kit_elements" FOR ALL
  USING (is_system_rls_session()) WITH CHECK (is_system_rls_session());
--> statement-breakpoint
ALTER TABLE "kit_element_versions" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "kit_element_versions_private_access" ON "kit_element_versions";--> statement-breakpoint
CREATE POLICY "kit_element_versions_private_access" ON "kit_element_versions" FOR ALL
  USING (can_manage_private_creator_profile(creator_profile_id))
  WITH CHECK (can_manage_private_creator_profile(creator_profile_id));--> statement-breakpoint
DROP POLICY IF EXISTS "kit_element_versions_system_all" ON "kit_element_versions";--> statement-breakpoint
CREATE POLICY "kit_element_versions_system_all" ON "kit_element_versions" FOR ALL
  USING (is_system_rls_session()) WITH CHECK (is_system_rls_session());
--> statement-breakpoint
ALTER TABLE "kit_pins" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "kit_pins_private_access" ON "kit_pins";--> statement-breakpoint
CREATE POLICY "kit_pins_private_access" ON "kit_pins" FOR ALL
  USING (can_manage_private_creator_profile(creator_profile_id))
  WITH CHECK (can_manage_private_creator_profile(creator_profile_id));--> statement-breakpoint
DROP POLICY IF EXISTS "kit_pins_system_all" ON "kit_pins";--> statement-breakpoint
CREATE POLICY "kit_pins_system_all" ON "kit_pins" FOR ALL
  USING (is_system_rls_session()) WITH CHECK (is_system_rls_session());
--> statement-breakpoint
ALTER TABLE "kept_shots" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "kept_shots_private_access" ON "kept_shots";--> statement-breakpoint
CREATE POLICY "kept_shots_private_access" ON "kept_shots" FOR ALL
  USING (can_manage_private_creator_profile(creator_profile_id))
  WITH CHECK (can_manage_private_creator_profile(creator_profile_id));--> statement-breakpoint
DROP POLICY IF EXISTS "kept_shots_system_all" ON "kept_shots";--> statement-breakpoint
CREATE POLICY "kept_shots_system_all" ON "kept_shots" FOR ALL
  USING (is_system_rls_session()) WITH CHECK (is_system_rls_session());
--> statement-breakpoint
ALTER TABLE "kept_shot_kit_versions" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "kept_shot_kit_versions_private_access" ON "kept_shot_kit_versions";--> statement-breakpoint
CREATE POLICY "kept_shot_kit_versions_private_access" ON "kept_shot_kit_versions" FOR ALL
  USING (can_manage_private_creator_profile(creator_profile_id))
  WITH CHECK (can_manage_private_creator_profile(creator_profile_id));--> statement-breakpoint
DROP POLICY IF EXISTS "kept_shot_kit_versions_system_all" ON "kept_shot_kit_versions";--> statement-breakpoint
CREATE POLICY "kept_shot_kit_versions_system_all" ON "kept_shot_kit_versions" FOR ALL
  USING (is_system_rls_session()) WITH CHECK (is_system_rls_session());
--> statement-breakpoint
ALTER TABLE "kit_artboards" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "kit_artboards_private_access" ON "kit_artboards";--> statement-breakpoint
CREATE POLICY "kit_artboards_private_access" ON "kit_artboards" FOR ALL
  USING (can_manage_private_creator_profile(creator_profile_id))
  WITH CHECK (can_manage_private_creator_profile(creator_profile_id));--> statement-breakpoint
DROP POLICY IF EXISTS "kit_artboards_system_all" ON "kit_artboards";--> statement-breakpoint
CREATE POLICY "kit_artboards_system_all" ON "kit_artboards" FOR ALL
  USING (is_system_rls_session()) WITH CHECK (is_system_rls_session());
--> statement-breakpoint
ALTER TABLE "kit_artboard_revisions" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "kit_artboard_revisions_private_access" ON "kit_artboard_revisions";--> statement-breakpoint
CREATE POLICY "kit_artboard_revisions_private_access" ON "kit_artboard_revisions" FOR ALL
  USING (EXISTS (
    SELECT 1 FROM kit_artboards b
    WHERE b.id = artboard_id AND can_manage_private_creator_profile(b.creator_profile_id)
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM kit_artboards b
    WHERE b.id = artboard_id AND can_manage_private_creator_profile(b.creator_profile_id)
  ));--> statement-breakpoint
DROP POLICY IF EXISTS "kit_artboard_revisions_system_all" ON "kit_artboard_revisions";--> statement-breakpoint
CREATE POLICY "kit_artboard_revisions_system_all" ON "kit_artboard_revisions" FOR ALL
  USING (is_system_rls_session()) WITH CHECK (is_system_rls_session());
--> statement-breakpoint
-- A locked kit element version is immutable. Make-canon appends vN+1; it
-- never rewrites a version. The locker reference may clear on user delete.
-- Deletes happen only through the element or stack cascade.
CREATE OR REPLACE FUNCTION enforce_kit_element_version_immutable()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF NOT EXISTS (SELECT 1 FROM kit_elements e WHERE e.id = OLD.element_id)
      OR NOT EXISTS (SELECT 1 FROM asset_versions v WHERE v.id = OLD.asset_version_id)
    THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'locked kit element versions are append-only';
  END IF;
  IF NEW.locked_by IS NULL
    AND (to_jsonb(NEW) - 'locked_by') = (to_jsonb(OLD) - 'locked_by')
  THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'locked kit element versions are immutable';
END;
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS kit_element_version_immutable_guard ON kit_element_versions;
--> statement-breakpoint
CREATE TRIGGER kit_element_version_immutable_guard
  BEFORE UPDATE OR DELETE ON kit_element_versions
  FOR EACH ROW EXECUTE FUNCTION enforce_kit_element_version_immutable();
--> statement-breakpoint
-- Versions of one element number 1..N with no gaps, so "latest" is max().
CREATE OR REPLACE FUNCTION enforce_kit_element_version_sequence()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.version_number <> COALESCE(
    (SELECT max(v.version_number) FROM kit_element_versions v WHERE v.element_id = NEW.element_id),
    0
  ) + 1 THEN
    RAISE EXCEPTION 'kit element versions must be appended in order';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS kit_element_version_sequence_guard ON kit_element_versions;
--> statement-breakpoint
CREATE TRIGGER kit_element_version_sequence_guard
  BEFORE INSERT ON kit_element_versions
  FOR EACH ROW EXECUTE FUNCTION enforce_kit_element_version_sequence();
--> statement-breakpoint
-- Artboard revisions are append-only; restore appends a copy of old state.
CREATE OR REPLACE FUNCTION enforce_kit_artboard_revision_append_only()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF NOT EXISTS (SELECT 1 FROM kit_artboards b WHERE b.id = OLD.artboard_id) THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'kit artboard revisions are append-only';
  END IF;
  IF NEW.actor_user_id IS NULL
    AND (to_jsonb(NEW) - 'actor_user_id') = (to_jsonb(OLD) - 'actor_user_id')
  THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'kit artboard revisions are append-only';
END;
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS kit_artboard_revision_append_only_guard ON kit_artboard_revisions;
--> statement-breakpoint
CREATE TRIGGER kit_artboard_revision_append_only_guard
  BEFORE UPDATE OR DELETE ON kit_artboard_revisions
  FOR EACH ROW EXECUTE FUNCTION enforce_kit_artboard_revision_append_only();
