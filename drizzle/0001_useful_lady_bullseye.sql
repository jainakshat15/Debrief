ALTER TYPE "public"."class_status" ADD VALUE 'completed';--> statement-breakpoint
CREATE TABLE "teacher_holidays" (
	"org_id" text NOT NULL,
	"teacher_id" text NOT NULL,
	"date" date NOT NULL,
	"label" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "teacher_holidays_org_id_teacher_id_date_pk" PRIMARY KEY("org_id","teacher_id","date")
);
--> statement-breakpoint
ALTER TABLE "classes" ADD COLUMN "time_zone" text DEFAULT 'Asia/Kolkata' NOT NULL;--> statement-breakpoint
ALTER TABLE "classes" ADD COLUMN "series_id" text;--> statement-breakpoint
ALTER TABLE "classes" ADD COLUMN "recurrence" jsonb;--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "meeting_url" text;--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "settings" jsonb;--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "time_zone" text DEFAULT 'Asia/Kolkata' NOT NULL;--> statement-breakpoint
ALTER TABLE "chapters" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "topics" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "teacher_holidays" ADD CONSTRAINT "teacher_holidays_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teacher_holidays" ADD CONSTRAINT "teacher_holidays_teacher_id_users_id_fk" FOREIGN KEY ("teacher_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "classes_series_idx" ON "classes" USING btree ("series_id");