DO $$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'creator_agent_kind') THEN
		CREATE TYPE "public"."creator_agent_kind" AS ENUM('claude_code', 'codex', 'cursor', 'chatgpt', 'grok', 'mcp', 'webhook', 'custom');
	END IF;
	IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'creator_agent_status') THEN
		CREATE TYPE "public"."creator_agent_status" AS ENUM('connected', 'paused', 'disconnected');
	END IF;
END $$;
--> statement-breakpoint
ALTER TYPE "public"."task_assignee_kind" ADD VALUE IF NOT EXISTS 'agent' AFTER 'jovie';
--> statement-breakpoint
ALTER TYPE "public"."task_assignee_kind" ADD VALUE IF NOT EXISTS 'contact' AFTER 'agent';
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "creator_agents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"creator_profile_id" uuid NOT NULL,
	"name" text NOT NULL,
	"kind" "creator_agent_kind" DEFAULT 'custom' NOT NULL,
	"role_label" text,
	"webhook_url" text,
	"token_hash" text NOT NULL,
	"token_prefix" text NOT NULL,
	"status" "creator_agent_status" DEFAULT 'connected' NOT NULL,
	"last_seen_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "assignee_agent_id" uuid;
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "assignee_contact_person_id" uuid;
--> statement-breakpoint
DO $$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'creator_agents_creator_profile_id_creator_profiles_id_fk') THEN
		ALTER TABLE "creator_agents" ADD CONSTRAINT "creator_agents_creator_profile_id_creator_profiles_id_fk" FOREIGN KEY ("creator_profile_id") REFERENCES "public"."creator_profiles"("id") ON DELETE cascade ON UPDATE no action;
	END IF;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "creator_agents_profile_status_idx" ON "creator_agents" USING btree ("creator_profile_id","status");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "creator_agents_token_hash_unique" ON "creator_agents" USING btree ("token_hash");
--> statement-breakpoint
DO $$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tasks_assignee_agent_id_creator_agents_id_fk') THEN
		ALTER TABLE "tasks" ADD CONSTRAINT "tasks_assignee_agent_id_creator_agents_id_fk" FOREIGN KEY ("assignee_agent_id") REFERENCES "public"."creator_agents"("id") ON DELETE set null ON UPDATE no action NOT VALID;
	END IF;
END $$;
--> statement-breakpoint
ALTER TABLE "tasks" VALIDATE CONSTRAINT "tasks_assignee_agent_id_creator_agents_id_fk";
--> statement-breakpoint
DO $$
BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tasks_assignee_contact_person_id_creator_contact_people_id_fk') THEN
		ALTER TABLE "tasks" ADD CONSTRAINT "tasks_assignee_contact_person_id_creator_contact_people_id_fk" FOREIGN KEY ("assignee_contact_person_id") REFERENCES "public"."creator_contact_people"("id") ON DELETE set null ON UPDATE no action NOT VALID;
	END IF;
END $$;
--> statement-breakpoint
ALTER TABLE "tasks" VALIDATE CONSTRAINT "tasks_assignee_contact_person_id_creator_contact_people_id_fk";
