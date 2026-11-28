CREATE TABLE "release_email_monthly_usage" (
	"creator_profile_id" uuid NOT NULL,
	"period_month" text NOT NULL,
	"included_sent" integer DEFAULT 0 NOT NULL,
	"overage_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "release_email_monthly_usage_creator_profile_id_period_month_pk" PRIMARY KEY("creator_profile_id","period_month"),
	CONSTRAINT "release_email_monthly_usage_counts_check" CHECK ("release_email_monthly_usage"."included_sent" >= 0 AND "release_email_monthly_usage"."overage_count" >= 0),
	CONSTRAINT "release_email_monthly_usage_period_check" CHECK ("release_email_monthly_usage"."period_month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$')
);
--> statement-breakpoint
ALTER TABLE "release_email_monthly_usage" ADD CONSTRAINT "release_email_monthly_usage_creator_profile_id_creator_profiles_id_fk" FOREIGN KEY ("creator_profile_id") REFERENCES "public"."creator_profiles"("id") ON DELETE cascade ON UPDATE no action;