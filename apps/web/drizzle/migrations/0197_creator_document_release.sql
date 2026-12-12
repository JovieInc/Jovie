ALTER TABLE "creator_documents" ADD COLUMN "release_id" uuid;--> statement-breakpoint
-- Existing rows have NULL release_id. Enforce new writes without scanning the table.
ALTER TABLE "creator_documents" ADD CONSTRAINT "creator_documents_release_id_discog_releases_id_fk" FOREIGN KEY ("release_id") REFERENCES "public"."discog_releases"("id") ON DELETE set null ON UPDATE no action NOT VALID;
