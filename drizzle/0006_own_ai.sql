CREATE TABLE "ai_connections" (
	"user_id" text NOT NULL,
	"provider" text NOT NULL,
	"active" boolean DEFAULT false NOT NULL,
	"activated_at" timestamp with time zone,
	"model" text NOT NULL,
	"secret_enc" text,
	"secret_hint" text,
	"runtime" text,
	"label" text,
	"context_tokens" integer,
	"last_seen_at" timestamp with time zone,
	"problem" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_connections_user_id_provider_pk" PRIMARY KEY("user_id","provider")
);
--> statement-breakpoint
CREATE TABLE "ai_local_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"key" text NOT NULL,
	"job_id" text,
	"path" text NOT NULL,
	"body" jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"answer" text DEFAULT '' NOT NULL,
	"error" text,
	"tries" integer DEFAULT 0 NOT NULL,
	"heartbeat_at" timestamp with time zone,
	"read_at" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "waiting_for" text;--> statement-breakpoint
ALTER TABLE "ai_connections" ADD CONSTRAINT "ai_connections_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_local_requests" ADD CONSTRAINT "ai_local_requests_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ai_connections_one_active_uq" ON "ai_connections" USING btree ("user_id") WHERE "ai_connections"."active";--> statement-breakpoint
CREATE UNIQUE INDEX "ai_local_requests_key_uq" ON "ai_local_requests" USING btree ("key");--> statement-breakpoint
CREATE INDEX "ai_local_requests_user_idx" ON "ai_local_requests" USING btree ("user_id","status");--> statement-breakpoint
CREATE INDEX "ai_local_requests_job_idx" ON "ai_local_requests" USING btree ("job_id");--> statement-breakpoint
CREATE INDEX "jobs_waiting_idx" ON "jobs" USING btree ("waiting_for") WHERE "jobs"."waiting_for" is not null;