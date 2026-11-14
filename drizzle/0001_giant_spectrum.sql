ALTER TYPE "public"."content_type" ADD VALUE 'cheatsheet' BEFORE 'file';--> statement-breakpoint
ALTER TYPE "public"."content_type" ADD VALUE 'case_study' BEFORE 'file';--> statement-breakpoint
ALTER TYPE "public"."content_type" ADD VALUE 'link' BEFORE 'quiz';--> statement-breakpoint
ALTER TYPE "public"."question_kind" ADD VALUE 'numeric';--> statement-breakpoint
ALTER TYPE "public"."question_kind" ADD VALUE 'long';--> statement-breakpoint
ALTER TYPE "public"."quiz_timer_mode" ADD VALUE 'both';--> statement-breakpoint
ALTER TABLE "quiz_attempts" ADD COLUMN "deadline_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "quiz_attempts" ADD COLUMN "question_order" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "quiz_attempts" ADD COLUMN "option_orders" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "quiz_attempts" ADD COLUMN "current_index" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "quiz_attempts" ADD COLUMN "current_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "quiz_attempts" ADD COLUMN "needs_grading" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "quiz_attempts" ADD COLUMN "graded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "quiz_attempts" ADD COLUMN "graded_by_id" text;--> statement-breakpoint
ALTER TABLE "quiz_attempts" ADD COLUMN "passed" boolean;--> statement-breakpoint
ALTER TABLE "content_shares" ADD COLUMN "opens_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "quiz_questions" ADD COLUMN "numeric_answer" real;--> statement-breakpoint
ALTER TABLE "quiz_questions" ADD COLUMN "tolerance" real DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "quiz_questions" ADD COLUMN "section" text;--> statement-breakpoint
ALTER TABLE "quizzes" ADD COLUMN "instructions" text;--> statement-breakpoint
ALTER TABLE "quizzes" ADD COLUMN "pass_mark_pct" integer;--> statement-breakpoint
ALTER TABLE "quizzes" ADD COLUMN "closed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "quiz_attempts" ADD CONSTRAINT "quiz_attempts_graded_by_id_users_id_fk" FOREIGN KEY ("graded_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "quiz_attempts_org_grading_idx" ON "quiz_attempts" USING btree ("org_id","needs_grading");--> statement-breakpoint
ALTER TABLE "quizzes" ADD CONSTRAINT "quizzes_pass_mark_range" CHECK ("quizzes"."pass_mark_pct" is null or ("quizzes"."pass_mark_pct" >= 0 and "quizzes"."pass_mark_pct" <= 100));