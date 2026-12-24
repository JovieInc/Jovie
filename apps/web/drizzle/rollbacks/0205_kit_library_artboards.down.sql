-- Rollback for 0205_kit_library_artboards (JOV-17677).
--
-- Run by hand only, after reverting the application code that reads these
-- tables, then delete the 0205 row from drizzle.__drizzle_migrations.
-- Destroys kits, kit element manifests, kept shot provenance and artboard
-- history. Kit element and kept shot files stay in version_stacks /
-- asset_versions; this script removes those stacks too so the narrowed
-- version_stacks check holds.
--
-- Postgres cannot drop enum values, so 'kit', 'kit_element' and 'kept_shot'
-- stay on library_entity_type. They are unused once these tables are gone.

DROP TABLE IF EXISTS "kit_artboard_revisions";
DROP TABLE IF EXISTS "kit_artboards";
DROP TABLE IF EXISTS "kept_shot_kit_versions";
DROP TABLE IF EXISTS "kit_pins";
DROP TABLE IF EXISTS "kept_shots";
DROP TABLE IF EXISTS "kit_element_versions";
DROP TABLE IF EXISTS "kit_elements";
DROP TABLE IF EXISTS "kits";

DROP FUNCTION IF EXISTS enforce_kit_artboard_revision_append_only();
DROP FUNCTION IF EXISTS enforce_kit_element_version_sequence();
DROP FUNCTION IF EXISTS enforce_kit_element_version_immutable();

DROP TYPE IF EXISTS "public"."kit_purpose_source";
DROP TYPE IF EXISTS "public"."kit_import_purpose";
DROP TYPE IF EXISTS "public"."kit_element_type";

DELETE FROM "version_stacks" WHERE "work_type"::text IN ('kit_element', 'kept_shot');

ALTER TABLE "version_stacks" DROP CONSTRAINT IF EXISTS "version_stacks_work_type_check";
ALTER TABLE "version_stacks" ADD CONSTRAINT "version_stacks_work_type_check" CHECK ("version_stacks"."work_type"::text IN ('release', 'recording', 'photo')) NOT VALID;
