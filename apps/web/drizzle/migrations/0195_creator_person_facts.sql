DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_type JOIN pg_namespace ON pg_namespace.oid = pg_type.typnamespace
    WHERE typname = 'creator_role' AND nspname = 'public'
  ) THEN
    CREATE TYPE "public"."creator_role" AS ENUM('artist', 'model', 'actor', 'athlete', 'author', 'founder', 'podcaster', 'creator');
  END IF;
END $$;--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_type JOIN pg_namespace ON pg_namespace.oid = pg_type.typnamespace
    WHERE typname = 'person_fact_visibility' AND nspname = 'public'
  ) THEN
    CREATE TYPE "public"."person_fact_visibility" AS ENUM('public', 'on_request', 'private');
  END IF;
END $$;--> statement-breakpoint
CREATE TABLE "creator_person_facts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"creator_profile_id" uuid NOT NULL,
	"field_key" text NOT NULL,
	"value" jsonb NOT NULL,
	"visibility" "person_fact_visibility" DEFAULT 'private' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "creator_profiles" ADD COLUMN "roles" "creator_role"[] DEFAULT '{}'::creator_role[] NOT NULL;--> statement-breakpoint
ALTER TABLE "creator_person_facts" ADD CONSTRAINT "creator_person_facts_creator_profile_id_creator_profiles_id_fk" FOREIGN KEY ("creator_profile_id") REFERENCES "public"."creator_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "creator_person_facts_profile_field_idx" ON "creator_person_facts" USING btree ("creator_profile_id","field_key");
--> statement-breakpoint
UPDATE "creator_profiles"
SET "roles" = ARRAY[
  (CASE "creator_type"
    WHEN 'artist' THEN 'artist'
    WHEN 'podcaster' THEN 'podcaster'
    ELSE 'creator'
  END)::creator_role
]
WHERE "roles" = '{}'::creator_role[]
  AND "creator_type" IN ('artist', 'podcaster', 'influencer', 'creator');
