# planner — Class planner (depends on scheduling + syllabus)

Plan a chapter or a term for a batch in one table, check clashes and days off, then schedule every ready row as real
classes at once. Nothing reaches students until scheduled.

## Route

`/teach/planner?plan=` — plan chips; per plan: name, meeting link, "Fill from chapter", "Add class", "Save draft",
archive; summary line (classes · batches · date range · n ready · draft state); rows (select, #, topic select +
title + subject › chapter, date + weekday, time + duration + "until", batches / students with "Change", note, status
Ready / Needs attention / Scheduled ✓, ↑ ↓, duplicate a week later, remove) with problems listed under the row;
footer: "Sort by date", "Schedule all (n)" / "Schedule selected (n)" (confirm). "Days off" sheet for holidays.
Saved plans autosave (2 s after the last edit).

## Logic

- `proposePlan` (Fill from chapter): one row per topic (or AI-suggested sessions with `useAi`, task
  `planner.suggest_plan`) on the chosen weekdays from the start date, skipping days off and days the same batches
  already have a row in this plan.
- `checkPlanRows`: missing title/date/batch, time in the past, day off, batch or student double-booked (against
  scheduled classes and other rows of the plan) block the row; teaching two things at once warns.
- `schedulePlan`: re-checks, prepares each ready row with `prepareClass`, inserts **all classes in one transaction**
  (`insertPreparedClasses`, plan items get `class_id`), then sends invites. Rows with problems are skipped and reported.
- Wall-clock dates/times are in the teacher's zone (`plans.time_zone`).

Public API (`@/features/planner`): `proposePlan`, `schedulePlan`, `savePlan`, `getPlan`, `listPlans`, `checkPlanRows`,
holidays, `plannedRowsBetween` (calendar's "Planned" events).

## Data

`plans` (+ `meeting_url`, `settings`, `time_zone`), `plan_items`, new `teacher_holidays` (org, teacher, date, label)
in `src/db/schema/classes.ts`.

## Gating

Nav, page, actions (`feature: 'planner'`), services (`requireFeature('planner')`, and `scheduling` to schedule),
calendar's planned rows only when on, AI with the feature key, assistant tools via the manifest.

## Assistant tools

Actions (confirmed first): `planner_create_plan`, `planner_schedule_plan`.

## Tests

`server/planner.test.ts`: distribution skips days off and taken days; fill → clash with an existing class flagged →
save → schedule (2 scheduled, 1 skipped, plan items linked, topic planned) → re-schedule is a no-op; AI suggestion
with a fixture; plans private to their teacher; blocked when off. E2E: `tests/e2e/classes-teacher.spec.ts`.

## Prototype parity

| Prototype `#planner` | Route | Status |
|---|---|---|
| Plan chips, New plan, plan name, Fill from chapter, Add class, Save draft, summary + ready count, rows (topic, date, timing, batch/students + Change, notes), status, ↑ ↓ duplicate, Sort by date, Schedule all / selected | `/teach/planner` | Done |
| Video platform select | meeting link field | Changed: we can't create meeting links (no Google/Zoom integration), so the teacher pastes one link for the plan |
| Attach PDF per row as pre-class material | — | Gap: pre-class material belongs to `content_library` |
| Days off | "Days off" sheet | Done (new) |
