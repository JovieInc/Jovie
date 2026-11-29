CREATE TABLE IF NOT EXISTS "test_account_grants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"email" text NOT NULL,
	"owner" text NOT NULL,
	"run_id" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"expires_at" timestamp NOT NULL,
	"revoked_at" timestamp,
	CONSTRAINT "test_account_grants_expiry_check" CHECK ("test_account_grants"."expires_at" >= "test_account_grants"."created_at")
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "admin_expires_at" timestamp;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "test_account_grants_open_unique" ON "test_account_grants" USING btree ("kind","email") WHERE revoked_at IS NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "test_account_grants_open_expiry_idx" ON "test_account_grants" USING btree ("expires_at") WHERE revoked_at IS NULL;
