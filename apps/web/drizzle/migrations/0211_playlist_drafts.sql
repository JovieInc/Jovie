CREATE TABLE IF NOT EXISTS "playlist_drafts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"token_digest" text NOT NULL,
	"encrypted_token" text NOT NULL,
	"playlist_id" text NOT NULL,
	"title" text NOT NULL,
	"curator" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone DEFAULT now() + interval '1440 hours' NOT NULL,
	"disabled_at" timestamp with time zone,
	CONSTRAINT "playlist_drafts_token_digest_unique" UNIQUE("token_digest"),
	CONSTRAINT "playlist_draft_lifetime" CHECK ("playlist_drafts"."expires_at" = "playlist_drafts"."created_at" + interval '1440 hours'),
	CONSTRAINT "playlist_draft_spotify_id" CHECK ("playlist_drafts"."playlist_id" ~ '^[a-zA-Z0-9]{22}$'),
	CONSTRAINT "playlist_draft_names" CHECK (char_length("playlist_drafts"."title") between 1 and 240 and char_length("playlist_drafts"."curator") between 1 and 120 and position('@' in "playlist_drafts"."title") = 0 and position('@' in "playlist_drafts"."curator") = 0)
);
--> statement-breakpoint
ALTER TABLE "playlist_drafts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "playlist_drafts" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "playlist_drafts_system" ON "playlist_drafts";--> statement-breakpoint
CREATE POLICY "playlist_drafts_system" ON "playlist_drafts" FOR ALL
  USING (is_system_rls_session()) WITH CHECK (is_system_rls_session());
