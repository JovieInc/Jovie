CREATE TABLE IF NOT EXISTS "test_account_leases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"owner" text NOT NULL,
	"run_id" text NOT NULL,
	"purpose" text NOT NULL,
	"release_token_hash" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"expires_at" timestamp NOT NULL,
	"released_at" timestamp,
	"closed_at" timestamp,
	"closed_reason" text,
	CONSTRAINT "test_account_leases_expiry_check" CHECK ("test_account_leases"."expires_at" >= "test_account_leases"."created_at")
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "test_account_leases_email_unique" ON "test_account_leases" USING btree ("email");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "test_account_leases_open_expiry_idx" ON "test_account_leases" USING btree ("expires_at") WHERE closed_at IS NULL;