CREATE TABLE "insight_settings" (
	"user_id" text PRIMARY KEY NOT NULL,
	"attendance_pct" integer DEFAULT 75 NOT NULL,
	"average_pct" integer DEFAULT 60 NOT NULL,
	"score_drop_pts" integer DEFAULT 15 NOT NULL,
	"inactive_days" integer DEFAULT 14 NOT NULL,
	"flag_at" integer DEFAULT 3 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "assignments" ADD COLUMN "max_files" integer DEFAULT 5 NOT NULL;--> statement-breakpoint
ALTER TABLE "assignments" ADD COLUMN "max_file_mb" integer DEFAULT 20 NOT NULL;--> statement-breakpoint
ALTER TABLE "assignments" ADD COLUMN "file_kinds" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "assignments" ADD COLUMN "allow_late" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "assignments" ADD COLUMN "late_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "assignments" ADD COLUMN "late_penalty_pct" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "assignments" ADD COLUMN "rubric" jsonb;--> statement-breakpoint
ALTER TABLE "assignments" ADD COLUMN "remind_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "assignments" ADD COLUMN "last_reminded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN "attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN "extended_due_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN "penalty_pct" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN "raw_score" real;--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN "rubric_scores" jsonb;--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN "returned_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN "regrade_requested_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN "regrade_reason" text;--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN "regrade_resolved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN "reminded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "pricing_settings" ADD COLUMN "ai_budget_micro_usd" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "pricing_settings" ADD COLUMN "ai_budget_warn_pct" integer DEFAULT 80 NOT NULL;--> statement-breakpoint
ALTER TABLE "pricing_settings" ADD COLUMN "ai_budget_overrides" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "student_flags" ADD COLUMN "snoozed_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "student_flags" ADD COLUMN "resolved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "insight_settings" ADD CONSTRAINT "insight_settings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "student_flags_live_uq" ON "student_flags" USING btree ("org_id","teacher_id","student_id","kind") WHERE "student_flags"."status" <> 'resolved';--> statement-breakpoint
CREATE INDEX "ai_usage_model_idx" ON "ai_usage" USING btree ("model","created_at");--> statement-breakpoint
CREATE INDEX "audit_log_action_idx" ON "audit_log" USING btree ("action","created_at");--> statement-breakpoint
CREATE INDEX "audit_log_actor_idx" ON "audit_log" USING btree ("actor_id","created_at");--> statement-breakpoint
CREATE INDEX "jobs_status_updated_idx" ON "jobs" USING btree ("status","updated_at");--> statement-breakpoint
CREATE INDEX "usage_events_event_idx" ON "usage_events" USING btree ("event","created_at");--> statement-breakpoint
CREATE INDEX "usage_events_teacher_event_idx" ON "usage_events" USING btree ("teacher_id","event","created_at");--> statement-breakpoint
CREATE INDEX "webhook_events_status_idx" ON "webhook_events" USING btree ("status","received_at");--> statement-breakpoint
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_penalty_range" CHECK ("assignments"."late_penalty_pct" between 0 and 100);--> statement-breakpoint
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_file_limits" CHECK ("assignments"."max_files" between 0 and 20 and "assignments"."max_file_mb" between 1 and 500);--> statement-breakpoint
ALTER TABLE "pricing_settings" ADD CONSTRAINT "pricing_settings_ai_budget_nonneg" CHECK ("pricing_settings"."ai_budget_micro_usd" >= 0);--> statement-breakpoint
ALTER TABLE "pricing_settings" ADD CONSTRAINT "pricing_settings_ai_warn_range" CHECK ("pricing_settings"."ai_budget_warn_pct" BETWEEN 1 AND 100);