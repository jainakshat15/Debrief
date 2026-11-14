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
ALTER TABLE "student_flags" ADD COLUMN "snoozed_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "student_flags" ADD COLUMN "resolved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "insight_settings" ADD CONSTRAINT "insight_settings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "student_flags_live_uq" ON "student_flags" USING btree ("org_id","teacher_id","student_id","kind") WHERE "student_flags"."status" <> 'resolved';--> statement-breakpoint
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_penalty_range" CHECK ("assignments"."late_penalty_pct" between 0 and 100);--> statement-breakpoint
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_file_limits" CHECK ("assignments"."max_files" between 0 and 20 and "assignments"."max_file_mb" between 1 and 500);