ALTER TYPE "public"."recording_source" ADD VALUE 'extension';--> statement-breakpoint
CREATE TABLE "drive_connections" (
	"user_id" text PRIMARY KEY NOT NULL,
	"google_email" text,
	"refresh_token_enc" text NOT NULL,
	"access_token_enc" text,
	"access_token_expires_at" timestamp with time zone,
	"folder_id" text,
	"folder_name" text,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "recordings" ADD COLUMN "drive_file_id" text;--> statement-breakpoint
ALTER TABLE "recordings" ADD COLUMN "drive_owner_id" text;--> statement-breakpoint
ALTER TABLE "recordings" ADD COLUMN "drive_mime_type" text;--> statement-breakpoint
ALTER TABLE "recordings" ADD COLUMN "drive_size_bytes" bigint;--> statement-breakpoint
ALTER TABLE "recordings" ADD COLUMN "client_id" text;--> statement-breakpoint
ALTER TABLE "drive_connections" ADD CONSTRAINT "drive_connections_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recordings" ADD CONSTRAINT "recordings_drive_owner_id_users_id_fk" FOREIGN KEY ("drive_owner_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "recordings_owner_client_uq" ON "recordings" USING btree ("drive_owner_id","client_id");--> statement-breakpoint
-- Everything that costs the platform nothing to run is now free (the starter pack). Only prices still at their old default change; prices an admin set stay.
UPDATE "platform_features" SET "monthly_price_paise" = 0 WHERE ("key", "monthly_price_paise") IN (('scheduling', 19900), ('syllabus', 14900), ('planner', 14900), ('recording', 49900), ('attendance', 14900), ('content_library', 19900), ('quizzes', 24900), ('difficulty', 9900), ('assignments', 19900), ('messaging', 14900), ('notifications', 9900), ('dashboard', 9900), ('student_insights', 24900), ('student_portal', 19900));
