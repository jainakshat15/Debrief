# Backlog

Open items that are deliberately left for a later phase. Each has an owner plan.

| Item | Owner | Notes |
|---|---|---|
| Sign-in page e2e check (`tests/e2e/smoke.spec.ts`, `test.fixme('sign-in page renders')`) | 03-platform-ui | Un-`fixme` it when `/sign-in` exists. |
| `recording.webhook` job handler (`src/features/recording/jobs.ts`) is a stub that only logs | 06-recording | Process bot status / artifact events from `webhook_events`; mark rows `processed`/`ignored`. |
| Placeholder contribution components (`src/features/*/*.contribution.tsx`) render nothing | each feature plan | Replace with real tabs, widgets and settings sections. |
| S3 provider has no unit tests against a fake S3 (local-fs is tested) | 11-e2e-hardening | Exercise against MinIO in the Docker stack. |
| Notification preferences / digest scheduling | 09-communication | `notify()` sends per-event emails only. |
