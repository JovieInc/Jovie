CREATE TABLE IF NOT EXISTS "referral_commission_reversals" (
	"stripe_invoice_id" text PRIMARY KEY NOT NULL,
	"reversed_at" timestamp DEFAULT now() NOT NULL
);
