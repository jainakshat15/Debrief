CREATE TABLE "recorder_installs" (
	"user_id" text PRIMARY KEY NOT NULL,
	"version" text,
	"last_seen_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "recorder_installs" ADD CONSTRAINT "recorder_installs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;