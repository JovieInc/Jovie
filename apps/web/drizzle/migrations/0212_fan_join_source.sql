ALTER TABLE "notification_subscriptions" ADD COLUMN "source_object_type" text;--> statement-breakpoint
ALTER TABLE "notification_subscriptions" ADD COLUMN "source_object_id" uuid;--> statement-breakpoint
ALTER TABLE "notification_subscriptions" ADD COLUMN "source_link_id" uuid;