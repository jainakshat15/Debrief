-- Launch with the free starter pack only: AI features are "Coming soon" until an admin switches them on again
-- (Admin → Features). Teachers' own selections are kept. New databases start with them off anyway.
UPDATE "platform_features" SET "status" = 'off' WHERE "key" IN ('summaries', 'class_qa', 'ai_content', 'assistant');
