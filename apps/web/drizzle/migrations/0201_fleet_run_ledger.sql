CREATE TABLE IF NOT EXISTS "fleet_run_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"run_id" uuid NOT NULL,
	"event_key" text NOT NULL,
	"kind" text NOT NULL,
	"run_key" text NOT NULL,
	"name" text,
	"inference_calls" integer DEFAULT 0 NOT NULL,
	"tool_calls" integer DEFAULT 0 NOT NULL,
	"cost_usd" numeric(12, 6) DEFAULT '0' NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fleet_run_events_kind_check" CHECK (kind IN ('start', 'step', 'finish', 'deadline_exceeded', 'repair_opened'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "fleet_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"agent" text NOT NULL,
	"run_key" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"trigger_kind" text NOT NULL,
	"trigger_event_id" text,
	"user_id" uuid,
	"parent_run_id" uuid,
	"state" text DEFAULT 'queued' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"deadline_at" timestamp with time zone NOT NULL,
	"deadline_exceeded_at" timestamp with time zone,
	"model" text,
	"cost_usd" numeric(12, 6) DEFAULT '0' NOT NULL,
	"inference_calls" integer DEFAULT 0 NOT NULL,
	"tool_calls" integer DEFAULT 0 NOT NULL,
	"error" text,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"last_event_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "fleet_runs_state_check" CHECK (state IN ('queued', 'running', 'succeeded', 'failed', 'cancelled', 'timed_out')),
	CONSTRAINT "fleet_runs_counts_check" CHECK ("fleet_runs"."attempts" >= 0 AND "fleet_runs"."inference_calls" >= 0 AND "fleet_runs"."tool_calls" >= 0)
);
--> statement-breakpoint
ALTER TABLE "fleet_run_events" ADD CONSTRAINT "fleet_run_events_run_id_fleet_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."fleet_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fleet_runs" ADD CONSTRAINT "fleet_runs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fleet_runs" ADD CONSTRAINT "fleet_runs_parent_run_id_fleet_runs_id_fk" FOREIGN KEY ("parent_run_id") REFERENCES "public"."fleet_runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "fleet_run_events_run_event_key_uniq" ON "fleet_run_events" USING btree ("run_id","event_key");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "fleet_run_events_run_occurred_at_idx" ON "fleet_run_events" USING btree ("run_id","occurred_at");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "fleet_runs_agent_idempotency_key_uniq" ON "fleet_runs" USING btree ("agent","idempotency_key");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "fleet_runs_agent_created_at_idx" ON "fleet_runs" USING btree ("agent","created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "fleet_runs_open_deadline_idx" ON "fleet_runs" USING btree ("deadline_at") WHERE "fleet_runs"."state" IN ('queued', 'running');--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "fleet_runs_parent_run_id_idx" ON "fleet_runs" USING btree ("parent_run_id");