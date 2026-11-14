import 'server-only';
import { and, eq } from 'drizzle-orm';
import { assistantActions } from '@/db/schema';
import type { AssistantTool } from '@/lib/ai/tools';
import type { TeacherContext } from '@/lib/context';
import { getDb, type Db } from '@/lib/db';
import {
  AppError,
  conflict,
  featureDisabled,
  fromZodError,
  isAppError,
  notFound,
  toPublicError,
} from '@/lib/errors';
import { logger, errorForLog } from '@/lib/logger';
import { track } from '@/lib/usage';
import { editableFields } from '../lib/fields';
import { linkFromResult } from '../lib/links';
import { actionTitle } from '../lib/tool-labels';
import type { ActionView } from '../lib/types';
import { detailsFor, resolveNames } from './entities';
import { findTool, inputJsonSchema, toStorable } from './tools';

/**
 * Confirm-before-act. An action tool call never runs when the model makes it: it becomes an `assistant_actions` row
 * with status `proposed`. Only the teacher's explicit "Do it" runs it — through the same gate as the feature's own
 * action (the confirm is a `defineAction({ feature: 'assistant' })` with a fresh TeacherContext; here the tool's
 * feature is re-checked, the stored input re-validated with the feature's zod schema, and the feature's service
 * runs, which checks the feature and tenancy again).
 */
export type ActionRow = typeof assistantActions.$inferSelect;

function summarize(tool: AssistantTool, input: unknown): string {
  try {
    const text = tool.summarize?.(input);
    if (text?.trim()) return text.trim().slice(0, 300);
  } catch {
    // A summary is cosmetic; fall back to the title.
  }
  return actionTitle(tool.name);
}

export async function actionViews(
  ctx: TeacherContext,
  rows: ActionRow[],
  db: Db = getDb(),
): Promise<ActionView[]> {
  if (!rows.length) return [];
  const names = await resolveNames(
    ctx.orgId,
    rows.map((r) => r.input),
    db,
  );
  return rows.map((row) => {
    const tool = findTool(row.tool);
    return {
      id: row.id,
      tool: row.tool,
      feature: row.feature,
      title: actionTitle(row.tool),
      summary: row.summary,
      details: detailsFor(row.input, names),
      status: row.status,
      input: row.input,
      fields: tool && row.status === 'proposed' ? editableFields(inputJsonSchema(tool), row.input) : [],
      error: row.error,
      link: row.status === 'done' ? linkFromResult(row.result) : null,
      messageId: row.messageId,
      createdAt: row.createdAt.toISOString(),
    };
  });
}

/** Records a proposal from a model tool call (input already validated). Nothing runs. */
export async function proposeAction(
  ctx: TeacherContext,
  args: { threadId: string; messageId: string; toolCallId: string; tool: AssistantTool; input: unknown },
  db: Db = getDb(),
): Promise<ActionRow> {
  const [row] = await db
    .insert(assistantActions)
    .values({
      orgId: ctx.orgId,
      threadId: args.threadId,
      messageId: args.messageId,
      userId: ctx.userId,
      feature: args.tool.feature,
      tool: args.tool.name,
      toolCallId: args.toolCallId,
      summary: summarize(args.tool, args.input),
      input: args.input as object,
      status: 'proposed',
    })
    .returning();
  await track(ctx, 'assistant.action_proposed', { tool: args.tool.name });
  return row!;
}

async function loadOwn(ctx: TeacherContext, actionId: string, db: Db): Promise<ActionRow> {
  const [row] = await db
    .select()
    .from(assistantActions)
    .where(
      and(
        eq(assistantActions.id, actionId),
        eq(assistantActions.orgId, ctx.orgId),
        eq(assistantActions.userId, ctx.userId),
      ),
    )
    .limit(1);
  if (!row) throw notFound('Action');
  return row;
}

const STATUS_WORDS: Record<ActionRow['status'], string> = {
  proposed: 'waiting',
  confirmed: 'already running',
  done: 'already done',
  cancelled: 'cancelled',
  failed: 'already tried and failed',
};

function requireProposed(row: ActionRow): void {
  if (row.status !== 'proposed') throw conflict(`This action is ${STATUS_WORDS[row.status]}.`);
}

/** The tool for a stored action, only if its feature is (still) on for the teacher. */
function gatedTool(ctx: TeacherContext, row: ActionRow): AssistantTool {
  const tool = findTool(row.tool);
  if (!tool || tool.kind !== 'action') {
    throw new AppError('NOT_FOUND', { message: 'This action is no longer available.', retryable: false });
  }
  if (!ctx.features.has(tool.feature)) throw featureDisabled(tool.feature);
  return tool;
}

async function viewOf(ctx: TeacherContext, row: ActionRow, db: Db): Promise<ActionView> {
  const [view] = await actionViews(ctx, [row], db);
  return view!;
}

/** "Do it": runs the proposed action once. Throws (and records `failed`) when the feature's action fails. */
export async function confirmAction(
  ctx: TeacherContext,
  actionId: string,
  db: Db = getDb(),
): Promise<ActionView> {
  const row = await loadOwn(ctx, actionId, db);
  requireProposed(row);
  const tool = gatedTool(ctx, row);
  const parsed = tool.input.safeParse(row.input);
  if (!parsed.success)
    throw fromZodError(parsed.error, 'Some details are missing or wrong. Use Change to fix them.');

  // Claim it atomically so a double click (or two tabs) cannot run it twice.
  const [claimed] = await db
    .update(assistantActions)
    .set({ status: 'confirmed', confirmedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(assistantActions.id, row.id), eq(assistantActions.status, 'proposed')))
    .returning();
  if (!claimed) throw conflict('This action is already running.');

  try {
    const result = await tool.run(parsed.data, ctx);
    const [done] = await db
      .update(assistantActions)
      .set({
        status: 'done',
        result: toStorable(result) as object,
        completedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(assistantActions.id, row.id))
      .returning();
    await track(ctx, 'assistant.action_done', { tool: tool.name });
    return viewOf(ctx, done!, db);
  } catch (error) {
    const publicError = toPublicError(error);
    if (!isAppError(error))
      logger.error({ err: errorForLog(error), tool: tool.name }, 'assistant: action failed');
    // Fixable refusals (a clash, a bad value) leave the card open so the teacher can Change it and try again.
    const fixable = isAppError(error) && (error.code === 'VALIDATION' || error.code === 'CONFLICT');
    await db
      .update(assistantActions)
      .set(
        fixable
          ? { status: 'proposed', confirmedAt: null, error: publicError.message, updatedAt: new Date() }
          : { status: 'failed', error: publicError.message, completedAt: new Date(), updatedAt: new Date() },
      )
      .where(eq(assistantActions.id, row.id));
    throw error;
  }
}

export async function cancelAction(
  ctx: TeacherContext,
  actionId: string,
  db: Db = getDb(),
): Promise<ActionView> {
  const row = await loadOwn(ctx, actionId, db);
  requireProposed(row);
  const [cancelled] = await db
    .update(assistantActions)
    .set({ status: 'cancelled', updatedAt: new Date() })
    .where(and(eq(assistantActions.id, row.id), eq(assistantActions.status, 'proposed')))
    .returning();
  if (!cancelled) throw conflict('This action already changed.');
  return viewOf(ctx, cancelled, db);
}

/** "Change": replaces the proposed input after validating it with the feature's schema. */
export async function updateActionInput(
  ctx: TeacherContext,
  actionId: string,
  input: Record<string, unknown>,
  db: Db = getDb(),
): Promise<ActionView> {
  const row = await loadOwn(ctx, actionId, db);
  requireProposed(row);
  const tool = gatedTool(ctx, row);
  const parsed = tool.input.safeParse(input);
  if (!parsed.success) throw fromZodError(parsed.error, 'Check the highlighted details.');
  const [updated] = await db
    .update(assistantActions)
    .set({ input: input, summary: summarize(tool, parsed.data), error: null, updatedAt: new Date() })
    .where(and(eq(assistantActions.id, row.id), eq(assistantActions.status, 'proposed')))
    .returning();
  if (!updated) throw conflict('This action already changed.');
  return viewOf(ctx, updated, db);
}

/** For the follow-up turn after Do it: the action (must be finished) and a line for the model. */
export async function finishedActionEvent(
  ctx: TeacherContext,
  actionId: string,
  threadId: string,
  db: Db = getDb(),
): Promise<string> {
  const row = await loadOwn(ctx, actionId, db);
  if (row.threadId !== threadId) throw notFound('Action');
  if (row.status !== 'done' && row.status !== 'failed') throw conflict('This action has not run yet.');
  const link = row.status === 'done' ? linkFromResult(row.result) : null;
  return row.status === 'done'
    ? `The teacher pressed Do it on "${row.summary}" (action ${row.id}); it is done.${link ? ` Link: ${link}` : ''} Confirm it in one short sentence${link ? ' with that link' : ''}, then suggest a sensible next step if there is one.`
    : `The teacher pressed Do it on "${row.summary}" (action ${row.id}) but it failed: ${row.error ?? 'unknown error'}. Explain briefly and suggest what to do.`;
}
