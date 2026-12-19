ALTER TABLE "approval_queue_items" ADD COLUMN "item_type" text;--> statement-breakpoint
ALTER TABLE "approval_queue_items" ADD COLUMN "actor" jsonb;--> statement-breakpoint
ALTER TABLE "approval_queue_items" ADD COLUMN "origin" jsonb;--> statement-breakpoint
ALTER TABLE "approval_queue_items" ADD COLUMN "requested_schema" jsonb;--> statement-breakpoint
ALTER TABLE "approval_queue_items" ADD COLUMN "evidence" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "approval_queue_items" ADD COLUMN "spend" jsonb;--> statement-breakpoint
ALTER TABLE "approval_queue_items" ADD COLUMN "expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "approval_queue_items" ADD COLUMN "traceparent" text;