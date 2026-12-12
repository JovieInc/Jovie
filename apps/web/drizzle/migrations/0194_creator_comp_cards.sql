DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_type
    WHERE typname = 'creator_comp_card_source'
      AND typnamespace = 'public'::regnamespace
  ) THEN
    CREATE TYPE "public"."creator_comp_card_source" AS ENUM ('uploaded', 'generated');
  END IF;
END $$;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "creator_comp_cards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"creator_profile_id" uuid NOT NULL,
	"role" text NOT NULL,
	"source" "creator_comp_card_source" NOT NULL,
	"file_url" text NOT NULL,
	"photo_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "creator_comp_cards_creator_profile_id_creator_profiles_id_fk" FOREIGN KEY ("creator_profile_id") REFERENCES "public"."creator_profiles"("id") ON DELETE cascade ON UPDATE no action,
	CONSTRAINT "creator_comp_cards_profile_role_unique" UNIQUE("creator_profile_id","role"),
	CONSTRAINT "creator_comp_cards_version_check" CHECK ("creator_comp_cards"."version" > 0)
);
--> statement-breakpoint
ALTER TABLE "creator_comp_cards" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "creator_comp_cards" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "creator_comp_cards_owner" ON "creator_comp_cards";--> statement-breakpoint
CREATE POLICY "creator_comp_cards_owner" ON "creator_comp_cards" FOR ALL
  USING (can_manage_private_creator_profile(creator_profile_id))
  WITH CHECK (can_manage_private_creator_profile(creator_profile_id));--> statement-breakpoint
DROP POLICY IF EXISTS "creator_comp_cards_system" ON "creator_comp_cards";--> statement-breakpoint
CREATE POLICY "creator_comp_cards_system" ON "creator_comp_cards" FOR ALL
  USING (is_system_rls_session()) WITH CHECK (is_system_rls_session());
