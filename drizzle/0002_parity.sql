CREATE TYPE "public"."student_progress_kind" AS ENUM('summary_read', 'todo_done');--> statement-breakpoint
CREATE TABLE "transcript_comments" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"class_id" text NOT NULL,
	"segment_id" text NOT NULL,
	"at_sec" real NOT NULL,
	"author_id" text,
	"author_role" text NOT NULL,
	"student_id" text,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "student_progress" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"student_id" text NOT NULL,
	"class_id" text NOT NULL,
	"kind" "student_progress_kind" NOT NULL,
	"ref_id" text NOT NULL,
	"done_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "speaker_turns" (
	"id" text PRIMARY KEY NOT NULL,
	"org_id" text NOT NULL,
	"recording_id" text NOT NULL,
	"class_id" text NOT NULL,
	"participant_id" text,
	"start_sec" real NOT NULL,
	"end_sec" real NOT NULL
);
--> statement-breakpoint
ALTER TABLE "plan_items" ADD COLUMN "content_item_id" text;--> statement-breakpoint
ALTER TABLE "transcript_comments" ADD CONSTRAINT "transcript_comments_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transcript_comments" ADD CONSTRAINT "transcript_comments_class_id_classes_id_fk" FOREIGN KEY ("class_id") REFERENCES "public"."classes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transcript_comments" ADD CONSTRAINT "transcript_comments_segment_id_transcript_segments_id_fk" FOREIGN KEY ("segment_id") REFERENCES "public"."transcript_segments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transcript_comments" ADD CONSTRAINT "transcript_comments_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transcript_comments" ADD CONSTRAINT "transcript_comments_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_progress" ADD CONSTRAINT "student_progress_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_progress" ADD CONSTRAINT "student_progress_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_progress" ADD CONSTRAINT "student_progress_class_id_classes_id_fk" FOREIGN KEY ("class_id") REFERENCES "public"."classes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "speaker_turns" ADD CONSTRAINT "speaker_turns_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "speaker_turns" ADD CONSTRAINT "speaker_turns_recording_id_recordings_id_fk" FOREIGN KEY ("recording_id") REFERENCES "public"."recordings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "speaker_turns" ADD CONSTRAINT "speaker_turns_class_id_classes_id_fk" FOREIGN KEY ("class_id") REFERENCES "public"."classes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "speaker_turns" ADD CONSTRAINT "speaker_turns_participant_id_participants_id_fk" FOREIGN KEY ("participant_id") REFERENCES "public"."participants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "transcript_comments_class_idx" ON "transcript_comments" USING btree ("class_id","at_sec");--> statement-breakpoint
CREATE INDEX "transcript_comments_segment_idx" ON "transcript_comments" USING btree ("segment_id");--> statement-breakpoint
CREATE UNIQUE INDEX "student_progress_kind_ref_student_uq" ON "student_progress" USING btree ("kind","ref_id","student_id");--> statement-breakpoint
CREATE INDEX "student_progress_student_idx" ON "student_progress" USING btree ("student_id","class_id");--> statement-breakpoint
CREATE INDEX "speaker_turns_recording_idx" ON "speaker_turns" USING btree ("recording_id","start_sec");