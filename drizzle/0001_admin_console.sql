ALTER TABLE "pricing_settings" ADD COLUMN "ai_budget_micro_usd" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "pricing_settings" ADD COLUMN "ai_budget_warn_pct" integer DEFAULT 80 NOT NULL;--> statement-breakpoint
ALTER TABLE "pricing_settings" ADD COLUMN "ai_budget_overrides" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
CREATE INDEX "ai_usage_model_idx" ON "ai_usage" USING btree ("model","created_at");--> statement-breakpoint
CREATE INDEX "audit_log_action_idx" ON "audit_log" USING btree ("action","created_at");--> statement-breakpoint
CREATE INDEX "audit_log_actor_idx" ON "audit_log" USING btree ("actor_id","created_at");--> statement-breakpoint
CREATE INDEX "jobs_status_updated_idx" ON "jobs" USING btree ("status","updated_at");--> statement-breakpoint
CREATE INDEX "usage_events_event_idx" ON "usage_events" USING btree ("event","created_at");--> statement-breakpoint
CREATE INDEX "usage_events_teacher_event_idx" ON "usage_events" USING btree ("teacher_id","event","created_at");--> statement-breakpoint
CREATE INDEX "webhook_events_status_idx" ON "webhook_events" USING btree ("status","received_at");--> statement-breakpoint
ALTER TABLE "pricing_settings" ADD CONSTRAINT "pricing_settings_ai_budget_nonneg" CHECK ("pricing_settings"."ai_budget_micro_usd" >= 0);--> statement-breakpoint
ALTER TABLE "pricing_settings" ADD CONSTRAINT "pricing_settings_ai_warn_range" CHECK ("pricing_settings"."ai_budget_warn_pct" BETWEEN 1 AND 100);