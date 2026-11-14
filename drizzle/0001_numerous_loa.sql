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
ALTER TABLE "class_questions" ADD COLUMN "class_topic_id" text;--> statement-breakpoint
ALTER TABLE "class_questions" ADD COLUMN "ai_suggestion" text;--> statement-breakpoint
ALTER TABLE "class_questions" ADD COLUMN "answered_at" timestamp with time zone;--> statement-breakpoint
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
ALTER TABLE "class_summary_versions" ADD CONSTRAINT "class_summary_versions_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_summary_versions" ADD CONSTRAINT "class_summary_versions_class_id_classes_id_fk" FOREIGN KEY ("class_id") REFERENCES "public"."classes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "class_summary_versions" ADD CONSTRAINT "class_summary_versions_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "class_summary_versions_class_version_uq" ON "class_summary_versions" USING btree ("class_id","version");--> statement-breakpoint
ALTER TABLE "attendance" ADD CONSTRAINT "attendance_participant_id_participants_id_fk" FOREIGN KEY ("participant_id") REFERENCES "public"."participants"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "participants" ADD CONSTRAINT "participants_suggested_student_id_students_id_fk" FOREIGN KEY ("suggested_student_id") REFERENCES "public"."students"("id") ON DELETE set null ON UPDATE no action;