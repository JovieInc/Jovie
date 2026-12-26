CREATE TABLE "approval_refill_leases" (
	"queue_key" text PRIMARY KEY NOT NULL,
	"owner" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
