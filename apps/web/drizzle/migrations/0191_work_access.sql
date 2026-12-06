CREATE TABLE IF NOT EXISTS "work_access_grants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"release_id" uuid NOT NULL,
	"grantee_profile_id" uuid NOT NULL,
	"artist_id" uuid NOT NULL,
	"status" text NOT NULL,
	"source" text,
	"requested_by_user_id" uuid,
	"decided_by_user_id" uuid,
	"requested_at" timestamp with time zone,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "work_access_grants_status_check" CHECK (status IN ('available', 'pending', 'granted', 'denied', 'revoked')),
	CONSTRAINT "work_access_grants_source_check" CHECK (source IS NULL OR source IN ('verified_credit', 'owner_approved')),
	CONSTRAINT "work_access_grants_granted_has_source" CHECK (status <> 'granted' OR source IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "work_identity_claims" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"value" text NOT NULL,
	"owner_profile_id" uuid NOT NULL,
	"release_id" uuid,
	"reserved_at" timestamp with time zone DEFAULT now() NOT NULL,
	"bound_at" timestamp with time zone,
	CONSTRAINT "work_identity_claims_kind_check" CHECK (kind IN ('upc', 'spotify_album', 'apple_music_album'))
);
--> statement-breakpoint
ALTER TABLE "work_access_grants" ADD CONSTRAINT "work_access_grants_release_id_discog_releases_id_fk" FOREIGN KEY ("release_id") REFERENCES "public"."discog_releases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_access_grants" ADD CONSTRAINT "work_access_grants_grantee_profile_id_creator_profiles_id_fk" FOREIGN KEY ("grantee_profile_id") REFERENCES "public"."creator_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_access_grants" ADD CONSTRAINT "work_access_grants_artist_id_artists_id_fk" FOREIGN KEY ("artist_id") REFERENCES "public"."artists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_access_grants" ADD CONSTRAINT "work_access_grants_requested_by_user_id_users_id_fk" FOREIGN KEY ("requested_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_access_grants" ADD CONSTRAINT "work_access_grants_decided_by_user_id_users_id_fk" FOREIGN KEY ("decided_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_identity_claims" ADD CONSTRAINT "work_identity_claims_owner_profile_id_creator_profiles_id_fk" FOREIGN KEY ("owner_profile_id") REFERENCES "public"."creator_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_identity_claims" ADD CONSTRAINT "work_identity_claims_release_id_discog_releases_id_fk" FOREIGN KEY ("release_id") REFERENCES "public"."discog_releases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "work_access_grants_release_grantee_unique" ON "work_access_grants" USING btree ("release_id","grantee_profile_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "work_access_grants_grantee_idx" ON "work_access_grants" USING btree ("grantee_profile_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "work_identity_claims_kind_value_unique" ON "work_identity_claims" USING btree ("kind","value");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "work_identity_claims_release_id_idx" ON "work_identity_claims" USING btree ("release_id");--> statement-breakpoint

-- Shared-work rows are private: a grant is visible to its grantee and to the
-- work's owner; an identity claim to its owner. FORCE RLS prevents table-owner
-- bypass; system jobs and the unset-session owner bridge mirror 0188.
ALTER TABLE "work_access_grants" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "work_identity_claims" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "work_access_grants" FORCE ROW LEVEL SECURITY;
ALTER TABLE "work_identity_claims" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint

DROP POLICY IF EXISTS "work_access_grants_party_access" ON "work_access_grants";
CREATE POLICY "work_access_grants_party_access" ON "work_access_grants" FOR ALL
  USING (
    can_manage_private_creator_profile(grantee_profile_id)
    OR EXISTS (
      SELECT 1 FROM "discog_releases" r
      WHERE r.id = release_id
        AND can_manage_private_creator_profile(r.creator_profile_id)
    )
  )
  WITH CHECK (
    can_manage_private_creator_profile(grantee_profile_id)
    OR EXISTS (
      SELECT 1 FROM "discog_releases" r
      WHERE r.id = release_id
        AND can_manage_private_creator_profile(r.creator_profile_id)
    )
  );
DROP POLICY IF EXISTS "work_access_grants_system_all" ON "work_access_grants";
CREATE POLICY "work_access_grants_system_all" ON "work_access_grants" FOR ALL
  USING (is_system_rls_session()) WITH CHECK (is_system_rls_session());
DROP POLICY IF EXISTS "work_access_grants_owner_bridge" ON "work_access_grants";
CREATE POLICY "work_access_grants_owner_bridge" ON "work_access_grants" FOR ALL
  USING (is_rls_session_unset() AND is_rls_table_owner('work_access_grants'))
  WITH CHECK (is_rls_session_unset() AND is_rls_table_owner('work_access_grants'));
--> statement-breakpoint

DROP POLICY IF EXISTS "work_identity_claims_owner_access" ON "work_identity_claims";
CREATE POLICY "work_identity_claims_owner_access" ON "work_identity_claims" FOR ALL
  USING (can_manage_private_creator_profile(owner_profile_id))
  WITH CHECK (can_manage_private_creator_profile(owner_profile_id));
DROP POLICY IF EXISTS "work_identity_claims_system_all" ON "work_identity_claims";
CREATE POLICY "work_identity_claims_system_all" ON "work_identity_claims" FOR ALL
  USING (is_system_rls_session()) WITH CHECK (is_system_rls_session());
DROP POLICY IF EXISTS "work_identity_claims_owner_bridge" ON "work_identity_claims";
CREATE POLICY "work_identity_claims_owner_bridge" ON "work_identity_claims" FOR ALL
  USING (is_rls_session_unset() AND is_rls_table_owner('work_identity_claims'))
  WITH CHECK (is_rls_session_unset() AND is_rls_table_owner('work_identity_claims'));
