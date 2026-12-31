# AI: ours, a teacher's own key, or a model on their computer

All AI calls go through `src/lib/ai` (`gateway.ts`). For each call the gateway picks one of three:

1. **The teacher's own AI** (`ai_connections`, one active per teacher), used for everything about that teacher, their
   students' questions included. No budget and no cost for us; usage is still counted.
2. **The platform's AI** (OpenRouter, `AI_*` in `.env`), when an admin turned AI features on.
3. Neither: AI features are locked ("Needs AI"). Connecting an AI switches them all on, unless
   the teacher chose only some of them before (`needsOwnAi`, `ownAi` in
   `src/lib/features/resolve.ts`). An institute that blocks a feature still blocks it.

## A key of their own

**Hidden for now** (`CLOUD_AI_OFFERED = false` in `cloud.ts`): it will be sold in a pack. While it is off, no screen or
message mentions it, connecting or switching to one is refused, and keys saved earlier are kept but not used. To bring it
back for some teachers only, replace the constant with a check of the teacher's pack in the places that read it. Tests that
need it on mock the constant (`ai-connections.integration.test.ts`).

`cloud.ts` lists the companies: text for the page, models, address and how their API differs (`dialect`). All speak the
usual chat format (`openrouter.ts`) except Anthropic (`anthropic.ts`). To add one: add an entry and check it in
`cloud.test.ts`. Keys are checked with one tiny question, stored encrypted (`crypto.ts`), and never shown again. When a key
stops working the reason is kept and shown in Settings. Model names get old: a teacher can type another one.

`portable-schema.ts` turns our schemas into the strict subset all of them accept.

## A model on their computer

The website can't reach a teacher's computer, so questions wait in `ai_local_requests`:

- `local.ts` writes the exact request for the engine, and reads the engine's own answer format. The app only passes it on,
  so improving prompts or parsing needs no new version of the app.
- The app asks `POST /api/desktop/ai/work` (every 2 s while the teacher is active, else 30 s) and sends the answer in
  pieces to `/work/[id]`. A question whose app went silent for a minute is given out again, three times at most. Every piece carries the attempt (`turn`) and how much was sent before
  (`at`), so a computer that woke up late can't write into the new answer and a repeated piece is added once.
- A **background job** doesn't wait: it goes back to the queue (`JobWaiting`, `jobs.waiting_for`) and runs again when the
  answer is there; answers it already has are kept until it ends. Code that catches errors in a job must let these
  through (`isJobWaiting`). It gives up after 7 days. A job that leaves something "being written" must not declare
  `feature`: AI may be turned off while it waits, and the runner would skip it (see `summaries.generate`).
- Someone **at the page** waits up to 280 s; pages under `/teach` allow 300 s.
- Text only, and much less of it: ask `inputCharsFor(teacherId, most)` before sending long text.

The app's side is `desktop/src/ai.rs`; models are in `desktop/llms.json` (pinned address, size and checksum) and which
laptop runs which is decided in `src/lib/desktop/llm-fit.ts`. The engine is llama.cpp, downloaded with the first model.
Original names appear only on `/licences` and in `desktop/THIRD-PARTY.md`.
