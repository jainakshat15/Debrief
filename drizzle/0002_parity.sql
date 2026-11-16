CREATE TYPE "public"."student_progress_kind" AS ENUM('summary_read', 'todo_done');--> statement-breakpoint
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
ALTER TABLE "plan_items" ADD COLUMN "content_item_id" text;--> statement-breakpoint
ALTER TABLE "student_progress" ADD CONSTRAINT "student_progress_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_progress" ADD CONSTRAINT "student_progress_student_id_students_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."students"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_progress" ADD CONSTRAINT "student_progress_class_id_classes_id_fk" FOREIGN KEY ("class_id") REFERENCES "public"."classes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "student_progress_kind_ref_student_uq" ON "student_progress" USING btree ("kind","ref_id","student_id");--> statement-breakpoint
CREATE INDEX "student_progress_student_idx" ON "student_progress" USING btree ("student_id","class_id");