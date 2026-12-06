DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_type
    WHERE typname = 'creator_document_author_kind'
      AND typnamespace = 'public'::regnamespace
  ) THEN
    CREATE TYPE "public"."creator_document_author_kind" AS ENUM('creator', 'jovie', 'automation');
  END IF;
END $$;
--> statement-breakpoint
ALTER TABLE "creator_document_revisions"
  ADD COLUMN IF NOT EXISTS "author_kind" "creator_document_author_kind" DEFAULT 'creator' NOT NULL;
