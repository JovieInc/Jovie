CREATE TABLE IF NOT EXISTS "merch_rights_checks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"creator_profile_id" uuid NOT NULL,
	"source_key" text NOT NULL,
	"source_type" text NOT NULL,
	"source_text" text NOT NULL,
	"provenance_title" text NOT NULL,
	"attestation_version" text NOT NULL,
	"attestation_text" text NOT NULL,
	"confirmed_by_clerk_user_id" text NOT NULL,
	"confirmed_at" timestamp DEFAULT now() NOT NULL,
	"revoked_at" timestamp
);
--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "merch_rights_checks" ADD CONSTRAINT "merch_rights_checks_creator_profile_id_creator_profiles_id_fk" FOREIGN KEY ("creator_profile_id") REFERENCES "public"."creator_profiles"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "merch_rights_checks_active_source_unique" ON "merch_rights_checks" USING btree ("creator_profile_id","source_key") WHERE "merch_rights_checks"."revoked_at" IS NULL;
