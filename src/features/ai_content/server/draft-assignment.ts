import 'server-only';
import { generateObject, registerAiFixture } from '@/lib/ai';
import { getEnv } from '@/lib/env';
import type { TeacherContext } from '@/lib/context';
import { conflict } from '@/lib/errors';
import { isEnabled, requireFeature } from '@/lib/features';
import { track } from '@/lib/usage';
import {
  aiAssignmentSchema,
  ASSIGNMENT_DRAFT_KINDS,
  draftAssignmentSchema,
  type AssignmentDraft,
  type AssignmentDraftKind,
  type DraftAssignmentInput,
} from '../schemas';
import { classMaterial, fitMaterial, topicMaterial, topicNames, type SourceMaterial } from './source';

export const DRAFT_ASSIGNMENT_TASK = 'ai_content.draft_assignment';

let offlineFixture = false;
/** Offline (fake AI in dev and e2e, not unit tests): a plausible draft built from the prompt's focus line. */
function ensureOfflineFixture() {
  const env = getEnv();
  if (offlineFixture || env.ai.provider !== 'fake' || env.isTest) return;
  offlineFixture = true;
  registerAiFixture(DRAFT_ASSIGNMENT_TASK, (req) => {
    const prompt = req.messages.map((m) => (typeof m.content === 'string' ? m.content : '')).join('\n');
    const focus = /^Focus on: (.*)\.$/m.exec(prompt)?.[1] ?? /^Class: (.*)$/m.exec(prompt)?.[1] ?? 'this topic';
    const marks = Number(/worth (\d+) marks/.exec(prompt)?.[1] ?? 20);
    return {
      object: {
        title: `Practice: ${focus}`,
        instructions: `Focus on ${focus}.\n\nTasks\n1. Explain ${focus} in your own words.\n2. Solve one worked example step by step.\n3. Solve a second example on your own.\n\nSubmit\n• Your working\n• Two sentences on what you found tricky\n\nMarking\n• Correctness 60% · Explanation 30% · Clarity 10%`,
        marks,
        rubric: [
          { label: 'Correctness', points: 6 },
          { label: 'Explanation', points: 3 },
          { label: 'Clarity', points: 1 },
        ],
      },
    };
  });
}

const SYSTEM = [
  'You draft homework assignments for a teacher. Be specific to the material given and use plain words and short sentences.',
  'Instructions are plain text (no Markdown headings, no HTML) with three short parts: "Tasks" (numbered), "Submit" (bullets) and "Marking" (one line).',
  'Only use facts from the material or well-established knowledge of the topic. Reply with JSON that matches the schema exactly.',
].join(' ');

const KIND_RULE: Record<AssignmentDraftKind, string> = {
  practice: 'Ask for 2–4 problems students solve, showing their working.',
  written: 'Ask for a written answer: explain, compare or argue in the student’s own words (about 300–500 words).',
  project: 'Ask for one small project or program students build, with a short write-up of what they did.',
};

const LEVEL_RULE = {
  easy: 'Level: easy. Start from a worked example and follow the same steps.',
  medium: '',
  hard: 'Level: hard. Include one extension of the student’s own and ask them to justify each step.',
  mixed: 'Mix the levels: start easy and end with one harder task.',
} as const;

/**
 * Splits `marks` across the AI's rubric so the points add up exactly (the assignment form requires that).
 * Drops empty criteria and keeps at most 6; each criterion gets at least 1 mark.
 */
export function fitRubric(raw: readonly { label: string; points: number }[], marks: number) {
  const rows = raw
    .map((r) => ({ label: r.label.trim().slice(0, 120), weight: Number.isFinite(r.points) && r.points > 0 ? r.points : 1 }))
    .filter((r) => r.label)
    .slice(0, 6);
  if (rows.length === 0 || marks < rows.length) return [];
  const total = rows.reduce((s, r) => s + r.weight, 0);
  const out = rows.map((r) => ({ label: r.label, points: Math.max(1, Math.floor((r.weight / total) * marks)) }));
  let diff = marks - out.reduce((s, r) => s + r.points, 0);
  // Hand out (or take back) the rounding difference from the largest criteria first.
  const order = out.map((_, i) => i).sort((a, b) => (out[b]?.points ?? 0) - (out[a]?.points ?? 0));
  for (let k = 0; diff !== 0 && k < order.length * marks; k++) {
    const row = out[order[k % order.length] ?? 0];
    if (!row) break;
    if (diff > 0) {
      row.points += 1;
      diff -= 1;
    } else if (row.points > 1) {
      row.points -= 1;
      diff += 1;
    }
  }
  return diff === 0 ? out : [];
}

/**
 * Drafts an assignment (title, instructions, marks, rubric suggestion) from a class the teacher taught or from
 * syllabus topics. Nothing is saved: the assignment form fills in the draft for the teacher to review.
 * Gated by `ai_content`; metered and budget-checked by `@/lib/ai` under the `ai_content` feature key.
 */
export async function draftAssignment(ctx: TeacherContext, raw: DraftAssignmentInput): Promise<AssignmentDraft> {
  requireFeature(ctx, 'ai_content');
  const input = draftAssignmentSchema.parse(raw);
  let material: SourceMaterial;
  if (input.classId) {
    material = await fitMaterial(ctx.userId, await classMaterial(ctx.orgId, ctx.userId, input.classId));
    if (input.topicIds.length && isEnabled(ctx, 'syllabus')) {
      for (const t of await topicNames(ctx.orgId, input.topicIds)) {
        if (!material.topics.some((x) => x.id === t.id)) material.topics.push(t);
      }
    }
  } else {
    material = await fitMaterial(ctx.userId, await topicMaterial(ctx.orgId, ctx.userId, input.topicIds, undefined));
  }
  const level = isEnabled(ctx, 'difficulty') && input.difficulty ? LEVEL_RULE[input.difficulty] : '';
  const focus = input.topicIds.flatMap((id) => material.topics.find((t) => t.id === id)?.name ?? []);
  const fixedMarks = input.marks && input.marks > 0 ? input.marks : null;
  ensureOfflineFixture();
  const res = await generateObject({
    feature: 'ai_content',
    task: DRAFT_ASSIGNMENT_TASK,
    caller: ctx,
    system: SYSTEM,
    schema: aiAssignmentSchema,
    schemaName: 'assignment',
    temperature: 0.4,
    prompt: [
      `Draft one assignment: ${ASSIGNMENT_DRAFT_KINDS[input.kind].toLowerCase()}. ${KIND_RULE[input.kind]}`,
      focus.length ? `Focus on: ${focus.join(', ')}.` : '',
      level,
      fixedMarks
        ? `It is worth ${fixedMarks} marks; the rubric points must add up to ${fixedMarks}.`
        : 'Suggest marks between 10 and 50; the rubric points must add up to the marks.',
      'Give 2–4 rubric criteria (for example Correctness, Explanation, Clarity).',
      '',
      material.text,
    ]
      .filter((l) => l !== '')
      .join('\n'),
    maxTokens: 2_500,
  });
  const o = res.object;
  const title = o.title.trim().slice(0, 160);
  const instructions = o.instructions.trim().slice(0, 20_000);
  if (!title || !instructions) throw conflict('The AI didn’t write anything we could use. Try again, or pick more topics.');
  const marks = fixedMarks ?? Math.min(200, Math.max(1, Math.round(Number.isFinite(o.marks) ? o.marks : 20)));
  const draft: AssignmentDraft = { title, instructions, marks, rubric: fitRubric(o.rubric, marks) };
  await track(ctx, 'ai_content.assignment_drafted', { kind: input.kind, source: input.classId ? 'class' : 'topic' });
  return draft;
}
