ALTER TYPE "public"."class_status" ADD VALUE 'completed';--> statement-breakpoint
ALTER TYPE "public"."content_type" ADD VALUE 'cheatsheet' BEFORE 'file';--> statement-breakpoint
ALTER TYPE "public"."content_type" ADD VALUE 'case_study' BEFORE 'file';--> statement-breakpoint
ALTER TYPE "public"."content_type" ADD VALUE 'link' BEFORE 'quiz';--> statement-breakpoint
ALTER TYPE "public"."question_kind" ADD VALUE 'numeric';--> statement-breakpoint
ALTER TYPE "public"."question_kind" ADD VALUE 'long';--> statement-breakpoint
ALTER TYPE "public"."quiz_timer_mode" ADD VALUE 'both';--> statement-breakpoint
CREATE TABLE "teacher_holidays" (
	"org_id" text NOT NULL,
	"teacher_id" text NOT NULL,
	"date" date NOT NULL,
	"label" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "teacher_holidays_org_id_teacher_id_date_pk" PRIMARY KEY("org_id","teacher_id","date")
);
--> statement-breakpoint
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
CREATE TABLE "notification_dismissals" (
	"user_id" text NOT NULL,
	"notification_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notification_dismissals_user_id_notification_id_pk" PRIMARY KEY("user_id","notification_id")
);
--> statement-breakpoint
CREATE TABLE "notification_preferences" (
	"user_id" text NOT NULL,
	"type" text NOT NULL,
	"in_app" boolean DEFAULT true NOT NULL,
	"email" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notification_preferences_user_id_type_pk" PRIMARY KEY("user_id","type")
);
--> statement-breakpoint
CREATE TABLE "notification_settings" (
	"user_id" text PRIMARY KEY NOT NULL,
	"daily_digest" boolean DEFAULT true NOT NULL,
	"last_digest_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "class_summary_versions" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"class_id" text NOT NULL,
	"version" integer NOT NULL,
	"reason" text NOT NULL,
	"snapshot" jsonb NOT NULL,
	"created_by_id" text,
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
ALTER TABLE "quiz_attempts" ADD COLUMN "deadline_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "quiz_attempts" ADD COLUMN "question_order" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "quiz_attempts" ADD COLUMN "option_orders" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "quiz_attempts" ADD COLUMN "current_index" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "quiz_attempts" ADD COLUMN "current_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "quiz_attempts" ADD COLUMN "needs_grading" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "quiz_attempts" ADD COLUMN "graded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "quiz_attempts" ADD COLUMN "graded_by_id" text;--> statement-breakpoint
ALTER TABLE "quiz_attempts" ADD COLUMN "passed" boolean;--> statement-breakpoint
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
ALTER TABLE "assistant_actions" ADD COLUMN "tool_call_id" text;--> statement-breakpoint
ALTER TABLE "classes" ADD COLUMN "time_zone" text DEFAULT 'Asia/Kolkata' NOT NULL;--> statement-breakpoint
ALTER TABLE "classes" ADD COLUMN "series_id" text;--> statement-breakpoint
ALTER TABLE "classes" ADD COLUMN "recurrence" jsonb;--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "meeting_url" text;--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "settings" jsonb;--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "time_zone" text DEFAULT 'Asia/Kolkata' NOT NULL;--> statement-breakpoint
ALTER TABLE "content_shares" ADD COLUMN "opens_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "quiz_questions" ADD COLUMN "numeric_answer" real;--> statement-breakpoint
ALTER TABLE "quiz_questions" ADD COLUMN "tolerance" real DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "quiz_questions" ADD COLUMN "section" text;--> statement-breakpoint
ALTER TABLE "quizzes" ADD COLUMN "instructions" text;--> statement-breakpoint
ALTER TABLE "quizzes" ADD COLUMN "pass_mark_pct" integer;--> statement-breakpoint
ALTER TABLE "quizzes" ADD COLUMN "closed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "pricing_settings" ADD COLUMN "ai_budget_micro_usd" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "pricing_settings" ADD COLUMN "ai_budget_warn_pct" integer DEFAULT 80 NOT NULL;--> statement-breakpoint
ALTER TABLE "pricing_settings" ADD COLUMN "ai_budget_overrides" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "student_flags" ADD COLUMN "snoozed_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "student_flags" ADD COLUMN "resolved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "class_questions" ADD COLUMN "class_topic_id" text;--> statement-breakpoint
ALTER TABLE "class_questions" ADD COLUMN "ai_suggestion" text;--> statement-breakpoint
ALTER TABLE "class_questions" ADD COLUMN "answered_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "teacher_id" text;--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "announcement_only" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "file_ids" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "ref_type" text;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "ref_id" text;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "deleted_by_id" text;--> statement-breakpoint
ALTER TABLE "teacher_profiles" ADD COLUMN "last_active_org_id" text;--> statement-breakpoint
ALTER TABLE "attendance" ADD COLUMN "left_early" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "attendance" ADD COLUMN "ai_status" "attendance_status" DEFAULT 'absent' NOT NULL;--> statement-breakpoint
ALTER TABLE "attendance" ADD COLUMN "participant_id" text;--> statement-breakpoint
ALTER TABLE "participants" ADD COLUMN "match_method" text;--> statement-breakpoint
ALTER TABLE "participants" ADD COLUMN "match_confidence" real;--> statement-breakpoint
ALTER TABLE "participants" ADD COLUMN "suggested_student_id" text;--> statement-breakpoint
ALTER TABLE "recordings" ADD COLUMN "meeting_url" text;--> statement-breakpoint
ALTER TABLE "recordings" ADD COLUMN "source_filename" text;--> statement-breakpoint
ALTER TABLE "recordings" ADD COLUMN "last_synced_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "recordings" ADD COLUMN "imported_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "class_summaries" ADD COLUMN "published_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "class_summaries" ADD COLUMN "audience_batch_ids" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "class_summaries" ADD COLUMN "generating_section" text;--> statement-breakpoint
ALTER TABLE "chapters" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "topics" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "teacher_holidays" ADD CONSTRAINT "teacher_holidays_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teacher_holidays" ADD CONSTRAINT "teacher_holidays_teacher_id_users_id_fk" FOREIGN KEY ("teacher_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insight_settings" ADD CONSTRAINT "insight_settings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_dismissals" ADD CONSTRAINT "notification_dismissals_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_dismissals" ADD CONSTRAINT "notification_dismissals_notification_id_notifications_id_fk" FOREIGN KEY ("notification_id") REFERENCES "public"."notifications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_settings" ADD CONSTRAINT "notification_settings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_summary_versions" ADD CONSTRAINT "class_summary_versions_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_summary_versions" ADD CONSTRAINT "class_summary_versions_class_id_classes_id_fk" FOREIGN KEY ("class_id") REFERENCES "public"."classes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_summary_versions" ADD CONSTRAINT "class_summary_versions_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "class_summary_versions_class_version_uq" ON "class_summary_versions" USING btree ("class_id","version");--> statement-breakpoint
ALTER TABLE "quiz_attempts" ADD CONSTRAINT "quiz_attempts_graded_by_id_users_id_fk" FOREIGN KEY ("graded_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_teacher_id_users_id_fk" FOREIGN KEY ("teacher_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_deleted_by_id_users_id_fk" FOREIGN KEY ("deleted_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teacher_profiles" ADD CONSTRAINT "teacher_profiles_last_active_org_id_organizations_id_fk" FOREIGN KEY ("last_active_org_id") REFERENCES "public"."organizations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attendance" ADD CONSTRAINT "attendance_participant_id_participants_id_fk" FOREIGN KEY ("participant_id") REFERENCES "public"."participants"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "participants" ADD CONSTRAINT "participants_suggested_student_id_students_id_fk" FOREIGN KEY ("suggested_student_id") REFERENCES "public"."students"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "quiz_attempts_org_grading_idx" ON "quiz_attempts" USING btree ("org_id","needs_grading");--> statement-breakpoint
CREATE INDEX "classes_series_idx" ON "classes" USING btree ("series_id");--> statement-breakpoint
CREATE UNIQUE INDEX "student_flags_live_uq" ON "student_flags" USING btree ("org_id","teacher_id","student_id","kind") WHERE "student_flags"."status" <> 'resolved';--> statement-breakpoint
CREATE UNIQUE INDEX "conversations_batch_teacher_uq" ON "conversations" USING btree ("batch_id","teacher_id") WHERE "conversations"."kind" = 'batch';--> statement-breakpoint
CREATE INDEX "messages_author_created_idx" ON "messages" USING btree ("author_id","created_at");--> statement-breakpoint
CREATE INDEX "ai_usage_model_idx" ON "ai_usage" USING btree ("model","created_at");--> statement-breakpoint
CREATE INDEX "audit_log_action_idx" ON "audit_log" USING btree ("action","created_at");--> statement-breakpoint
CREATE INDEX "audit_log_actor_idx" ON "audit_log" USING btree ("actor_id","created_at");--> statement-breakpoint
CREATE INDEX "jobs_status_updated_idx" ON "jobs" USING btree ("status","updated_at");--> statement-breakpoint
CREATE INDEX "usage_events_event_idx" ON "usage_events" USING btree ("event","created_at");--> statement-breakpoint
CREATE INDEX "usage_events_teacher_event_idx" ON "usage_events" USING btree ("teacher_id","event","created_at");--> statement-breakpoint
CREATE INDEX "webhook_events_status_idx" ON "webhook_events" USING btree ("status","received_at");--> statement-breakpoint
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_penalty_range" CHECK ("assignments"."late_penalty_pct" between 0 and 100);--> statement-breakpoint
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_file_limits" CHECK ("assignments"."max_files" between 0 and 20 and "assignments"."max_file_mb" between 1 and 500);--> statement-breakpoint
ALTER TABLE "quizzes" ADD CONSTRAINT "quizzes_pass_mark_range" CHECK ("quizzes"."pass_mark_pct" is null or ("quizzes"."pass_mark_pct" >= 0 and "quizzes"."pass_mark_pct" <= 100));--> statement-breakpoint
ALTER TABLE "pricing_settings" ADD CONSTRAINT "pricing_settings_ai_budget_nonneg" CHECK ("pricing_settings"."ai_budget_micro_usd" >= 0);--> statement-breakpoint
ALTER TABLE "pricing_settings" ADD CONSTRAINT "pricing_settings_ai_warn_range" CHECK ("pricing_settings"."ai_budget_warn_pct" BETWEEN 1 AND 100);