# Plan 10 — AI assistant (agent AI)

Feature: `assistant`. Prototype reference: `teacher/90-assistant.js`, `css/assistant.css`.

- Launcher bottom-right on every teacher page (shell slot), side panel on desktop, full-screen sheet on phone.
- Streaming chat (`/api/assistant/stream`, `defineRoute({ feature: 'assistant' })`, SSE) via `lib/ai.streamText` with
  tool calling. Teacher's tier, `chat` task kind. Threads persisted (`assistant_threads`, `assistant_messages`).
- **Tool registry** built per request from the manifests of the teacher's *effective* features
  (`src/features/assistant-tools.ts`): read tools run immediately; action tools never run directly — the model's
  call becomes an `assistant_actions` row with status `proposed`, rendered as a card with **Do it / Change / Cancel**;
  Do it executes the feature's action through the same `defineAction` path (same validation and gating), records the
  result, and the assistant continues. Change opens the prefilled form of that action.
- Context: current page (route + entity id) passed as context so suggestions fit the page; workspace, batches,
  today's date and time zone in the system prompt. Planning mode: multi-step plans (e.g. a chapter plan) shown as a
  checklist the teacher can approve step by step.
- Guardrails: tenant-scoped tools only; no tool for a disabled feature; rate limits; AI budget cap (`LIMIT_REACHED`
  message); prompt-injection hygiene (tool results are data; never execute actions without confirmation).
- Suggestions chips per page. Clear history. Shows "Uses <tier> AI".

## Tests
Registry only includes effective features' tools; action tool → proposed (never executed) → confirm executes via
action wrapper → result recorded; cancel; feature turned off between propose and confirm → FEATURE_DISABLED; streaming
route with fake AI; budget cap.
