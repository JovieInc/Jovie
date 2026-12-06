CREATE TABLE IF NOT EXISTS "approval_queue_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"contract" text DEFAULT 'jovie.approval/v1' NOT NULL,
	"recipient_user_id" text NOT NULL,
	"workspace" text NOT NULL,
	"source" text NOT NULL,
	"source_ref" text NOT NULL,
	"revision" text NOT NULL,
	"dedupe_key" text NOT NULL,
	"title" text NOT NULL,
	"recommendation" text NOT NULL,
	"facts" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"risk" text NOT NULL,
	"screenshot_url" text,
	"deep_link" text NOT NULL,
	"decision_default" jsonb,
	"state" text DEFAULT 'open' NOT NULL,
	"decision" text,
	"decided_via" text,
	"decided_at" timestamp with time zone,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"rank" integer DEFAULT 0 NOT NULL,
	"claimed_by" text,
	"lease_expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "approval_queue_events" (
	"id" text PRIMARY KEY NOT NULL,
	"type" text NOT NULL,
	"queue_key" text NOT NULL,
	"item_id" uuid,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"refilled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "approval_queue_items_open_dedupe_unique" ON "approval_queue_items" USING btree ("dedupe_key") WHERE state = 'open';--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "approval_queue_items_dedupe_idx" ON "approval_queue_items" USING btree ("dedupe_key");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "approval_queue_items_head_idx" ON "approval_queue_items" USING btree ("workspace","recipient_user_id","rank","created_at") WHERE state = 'open';--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "approval_queue_items_source_ref_idx" ON "approval_queue_items" USING btree ("source","source_ref");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "approval_queue_events_pending_action_idx" ON "approval_queue_events" USING btree ("queue_key","created_at") WHERE type = 'ovie.queue.action' AND refilled_at IS NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "approval_queue_events_item_idx" ON "approval_queue_events" USING btree ("item_id");
