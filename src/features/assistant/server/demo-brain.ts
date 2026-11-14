import 'server-only';
import { contentText, registerAiFixture, type AiMessage, type FakeFixture, type FakeResponse } from '@/lib/ai';
import { getEnv } from '@/lib/env';

/**
 * Offline assistant for the fake AI provider (dev without an OpenRouter key, the e2e build, demos). It is a fake
 * provider fixture for the `assistant.chat` task: a deterministic, rule-based "model" that reads the request exactly
 * like a real model would (system prompt, history, offered tools) and answers with text or tool calls — so the whole
 * runtime (tool loop, proposals, confirm cards, plans) runs end to end without the network.
 *
 * It only calls tools that are offered (so gating shows), and understands the suggestion chips plus a few phrasings.
 * Unit tests register their own fixtures instead; this one is never installed under Vitest.
 */
export const ASSISTANT_TASK = 'assistant.chat';

type Request = Parameters<Extract<FakeFixture, (...args: never[]) => unknown>>[0];

interface Batch {
  id: string;
  name: string;
}

interface ToolResult {
  tool: string;
  data?: unknown;
  status?: string;
  error?: unknown;
}

function systemText(req: Request): string {
  return req.messages.find((m) => m.role === 'system')?.content ?? '';
}

function batchesOf(system: string): Batch[] {
  const out: Batch[] = [];
  for (const m of system.matchAll(/^- (.+) \(id: (bat_[0-9A-Za-z_-]+),/gm))
    out.push({ name: m[1]!, id: m[2]! });
  return out;
}

function todayOf(system: string): Date {
  const m = /Today is \w+ (\d{4})-(\d{2})-(\d{2})/.exec(system);
  return m ? new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!)) : new Date();
}

function dateKey(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function addDays(d: Date, n: number): Date {
  return new Date(d.getTime() + n * 86_400_000);
}

function pageEntity(system: string, prefix: string): string | null {
  const m = new RegExp(`"this" most likely means id (${prefix}_[0-9A-Za-z_-]+)`).exec(system);
  return m?.[1] ?? null;
}

function timeOf(text: string, fallback: string): string {
  const m = /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i.exec(text);
  if (!m) return fallback;
  let h = Number(m[1]) % 12;
  if (m[3]!.toLowerCase() === 'pm') h += 12;
  return `${String(h).padStart(2, '0')}:${m[2] ?? '00'}`;
}

function pickBatch(text: string, batches: Batch[]): Batch | null {
  const lower = text.toLowerCase();
  return batches.find((b) => lower.includes(b.name.toLowerCase())) ?? batches[0] ?? null;
}

function lastUserIndex(messages: AiMessage[]): number {
  for (let i = messages.length - 1; i >= 0; i--) if (messages[i]!.role === 'user') return i;
  return -1;
}

function toolResultsSince(messages: AiMessage[], from: number): ToolResult[] {
  const out: ToolResult[] = [];
  for (const m of messages.slice(from + 1)) {
    if (m.role !== 'tool') continue;
    try {
      out.push(JSON.parse(m.content) as ToolResult);
    } catch {
      // ignore
    }
  }
  return out;
}

// ---------------------------------------------------------------- rendering tool data as an answer

function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v : typeof v === 'number' ? String(v) : null;
}

function itemLine(item: unknown): string {
  if (typeof item !== 'object' || item === null) return String(item);
  const r = item as Record<string, unknown>;
  const title = str(r.title) ?? str(r.name) ?? str(r.student) ?? str(r.subject) ?? str(r.topic) ?? 'Item';
  const link =
    str(r.link) ??
    (str(r.studentId) ? `/teach/students/${String(r.studentId)}` : null) ??
    (str(r.id)?.startsWith('cls_') ? `/teach/classes/${String(r.id)}` : null);
  const head = link && link.startsWith('/teach') ? `[${title}](${link})` : `**${title}**`;
  const extras: string[] = [];
  for (const key of ['when', 'status', 'kind', 'preview']) {
    const v = str(r[key]);
    if (v && key !== 'status') extras.push(v.length > 70 ? `${v.slice(0, 70)}…` : v);
  }
  if (typeof r.unread === 'number' && r.unread > 0) extras.push(`${r.unread} unread`);
  if (Array.isArray(r.batches) && r.batches.length) extras.push(r.batches.join(', '));
  if (Array.isArray(r.reasons) && r.reasons.length) extras.push(r.reasons.slice(0, 2).join('; '));
  if (typeof r.taught === 'number' && typeof r.total === 'number')
    extras.push(`${r.taught} of ${r.total} topics taught`);
  if (Array.isArray(r.notYet) && r.notYet.length) extras.push(`next: ${String(r.notYet[0])}`);
  if (r.late === true) extras.push('late');
  return `- ${head}${extras.length ? ` · ${extras.join(' · ')}` : ''}`;
}

function listIn(data: unknown): unknown[] | null {
  if (Array.isArray(data)) return data;
  if (data && typeof data === 'object') {
    for (const v of Object.values(data)) if (Array.isArray(v)) return v;
  }
  return null;
}

function renderData(tool: string, data: unknown): string {
  const list = listIn(data);
  if (list) {
    if (!list.length) {
      if (tool.includes('falling_behind')) return 'No one is falling behind right now.';
      if (tool.includes('work_to_grade')) return 'Nothing is waiting for a grade. You are all caught up.';
      if (tool.includes('list_classes')) return 'Nothing on your calendar for that time.';
      return 'I found nothing for that.';
    }
    const intro = tool.includes('falling_behind')
      ? `**${list.length} student${list.length === 1 ? ' is' : 's are'}** falling behind:`
      : tool.includes('work_to_grade')
        ? `**${list.length}** to grade:`
        : tool.includes('list_classes')
          ? `**${list.length} class${list.length === 1 ? '' : 'es'}** coming up:`
          : `Here is what I found (${list.length}):`;
    const more = list.length > 8 ? `\n\n…and ${list.length - 8} more.` : '';
    return `${intro}\n\n${list.slice(0, 8).map(itemLine).join('\n')}${more}`;
  }
  if (data && typeof data === 'object') {
    const r = data as Record<string, unknown>;
    const title = str(r.name) ?? str(r.title);
    const lines = Object.entries(r)
      .filter(([k, v]) => !['name', 'title', 'id', 'link'].includes(k) && (str(v) || typeof v === 'boolean'))
      .slice(0, 8)
      .map(([k, v]) => `- ${k.replace(/([A-Z])/g, ' $1').toLowerCase()}: ${String(v)}`);
    const link = str(r.link);
    return `${title ? (link ? `[${title}](${link})` : `**${title}**`) : 'Here are the details:'}\n\n${lines.join('\n')}`;
  }
  return 'Done.';
}

function afterTools(
  results: ToolResult[],
  userText: string,
  batches: Batch[],
  has: (t: string) => boolean,
): FakeResponse {
  const proposed = results.filter((r) => r.status === 'proposed');
  if (proposed.length > 1) {
    return {
      text: `Here is the plan as **${proposed.length} steps**. Nothing is scheduled yet: approve each step, or press **Do all**.`,
    };
  }
  if (proposed.length === 1)
    return { text: 'Here is what I will do. Check the details and press **Do it** when it looks right.' };

  // Two-step request: "remind students who haven't submitted" → look up assignments, then propose reminders.
  const status = results.find((r) => r.tool === 'assignments_status' && Array.isArray(r.data));
  if (status && /remind/i.test(userText) && has('assignments_remind_missing')) {
    const rows = status.data as {
      id?: string;
      title?: string;
      status?: string;
      counts?: Record<string, number>;
    }[];
    const target = rows.find((r) => r.status !== 'draft' && (r.counts?.missing ?? 1) > 0) ?? rows[0];
    if (target?.id)
      return { toolCalls: [{ name: 'assignments_remind_missing', arguments: { assignmentId: target.id } }] };
    return { text: 'You have no shared assignments with work missing.' };
  }
  void batches;
  const errors = results.filter((r) => r.error);
  if (errors.length && errors.length === results.length) {
    const e = errors[0]!.error;
    const message =
      typeof e === 'string' ? e : ((e as { message?: string }).message ?? 'something went wrong');
    return { text: `I couldn't get that: ${message}` };
  }
  return {
    text:
      results
        .filter((r) => 'data' in r)
        .map((r) => renderData(r.tool, r.data))
        .join('\n\n') || 'Done.',
  };
}

// ---------------------------------------------------------------- understanding a request

const HELP =
  'Hi! I work on your classes, students and work, and I always check with you before I change anything. Ask me who is falling behind, what needs grading or what is on this week, or ask me to schedule a class or post an update to a batch.';

function call(name: string, args: unknown, text?: string): FakeResponse {
  return { ...(text ? { text } : {}), toolCalls: [{ name, arguments: args }] };
}

function answerRequest(req: Request, text: string): FakeResponse {
  const system = systemText(req);
  const offered = new Set((req.tools ?? []).map((t) => t.name));
  const has = (t: string) => offered.has(t);
  const t = text.toLowerCase();
  const batches = batchesOf(system);
  const today = todayOf(system);
  const needs = (tool: string, what: string): FakeResponse | null =>
    has(tool)
      ? null
      : {
          text: `I can’t do that here: ${what} isn’t turned on for you. You can turn it on in Settings → Features.`,
        };

  if (/^(hi|hello|hey|help|what can you do)\b/.test(t.trim())) return { text: HELP };

  if (/falling behind|at risk|struggling|needs? attention/.test(t)) {
    return (
      needs('student_insights_falling_behind', 'Student insights') ??
      call('student_insights_falling_behind', {})
    );
  }
  if (/remind/.test(t)) return needs('assignments_status', 'Assignments') ?? call('assignments_status', {});
  if (/grad(e|ing)|to mark/.test(t)) {
    return (
      needs('assignments_work_to_grade', 'Assignments') ?? call('assignments_work_to_grade', { limit: 10 })
    );
  }
  if (/private note|add a note/.test(t)) {
    const studentId = pageEntity(system, 'stu');
    if (!studentId) return { text: 'Open the student’s profile first, then ask me again.' };
    return (
      needs('student_insights_add_note', 'Student insights') ??
      call('student_insights_add_note', { studentId, text: 'Check in about recent work and attendance.' })
    );
  }
  if (/how is|how's|doing\?/.test(t)) {
    const studentId = pageEntity(system, 'stu');
    const name = /how(?: is|'s) ([a-z]+)/i.exec(text)?.[1];
    if (!studentId && (!name || name.toLowerCase() === 'this')) return { text: 'Which student do you mean?' };
    return (
      needs('student_insights_student_summary', 'Student insights') ??
      call('student_insights_student_summary', studentId ? { studentId } : { name })
    );
  }
  if (/invited|this class/.test(t) && pageEntity(system, 'cls')) {
    return (
      needs('scheduling_get_class', 'Classes') ??
      call('scheduling_get_class', { classId: pageEntity(system, 'cls') })
    );
  }
  if (/\bplan\b/.test(t)) {
    const blocked = needs('scheduling_schedule_class', 'Classes and calendar');
    if (blocked) return blocked;
    const batch = pickBatch(text, batches);
    if (!batch) return { text: 'You have no batches yet. Create one on the Batches page first.' };
    const time = timeOf(text, '18:00');
    const days: Date[] = [];
    for (let d = addDays(today, 1); days.length < 3; d = addDays(d, 1)) {
      const dow = d.getUTCDay();
      if (dow === 1 || dow === 3) days.push(d);
    }
    return {
      text: `I'll plan the next three classes for ${batch.name} on Mondays and Wednesdays.`,
      toolCalls: days.map((d, i) => ({
        name: 'scheduling_schedule_class',
        arguments: {
          title: `Next chapter, part ${i + 1}`,
          date: dateKey(d),
          time,
          durationMin: 60,
          batchIds: [batch.id],
        },
      })),
    };
  }
  if (/schedule (a )?class|book a class|set up a class/.test(t)) {
    const blocked = needs('scheduling_schedule_class', 'Classes and calendar');
    if (blocked) return blocked;
    const batch = pickBatch(text, batches);
    if (!batch) return { text: 'You have no batches yet. Create one on the Batches page first.' };
    const date = /today/.test(t) ? today : addDays(today, 1);
    return call('scheduling_schedule_class', {
      title: `${batch.name} class`,
      date: dateKey(date),
      time: timeOf(text, '17:00'),
      durationMin: 60,
      batchIds: [batch.id],
    });
  }
  if (/post|update to|message (the )?batch|tell (the )?batch/.test(t)) {
    const blocked = needs('messaging_post_to_batch', 'Messages');
    if (blocked) return blocked;
    const batch = pickBatch(text, batches);
    if (!batch) return { text: 'You have no batches yet.' };
    const quoted = /["“]([^"”]{3,})["”]/.exec(text)?.[1];
    return call('messaging_post_to_batch', {
      batchId: batch.id,
      body:
        quoted ??
        'Hi everyone! A quick reminder to review the notes from our last class before the next one.',
    });
  }
  if (/unread|chats|messages|inbox/.test(t)) {
    return (
      needs('messaging_list_chats', 'Messages') ??
      call('messaging_list_chats', { unreadOnly: /unread/.test(t) })
    );
  }
  if (/teach next|syllabus|covered|coverage/.test(t)) {
    const blocked = needs('syllabus_coverage', 'Syllabus');
    if (blocked) return blocked;
    const batch = pickBatch(text, batches);
    if (!batch) return { text: 'You have no batches yet.' };
    return call('syllabus_coverage', { batchId: batch.id });
  }
  if (/today|this week|on this week|coming up|upcoming|calendar|what's on|whats on/.test(t)) {
    return (
      needs('scheduling_list_classes', 'Classes and calendar') ??
      call('scheduling_list_classes', { fromDaysAgo: 0, days: /today/.test(t) ? 1 : 7 })
    );
  }
  return {
    text: 'Sorry, I didn’t get that. I can tell you who is falling behind, what needs grading or what’s on this week, and I can schedule a class or post an update to a batch. Try one of the suggestions below.',
  };
}

export function demoBrain(req: Request): FakeResponse {
  const at = lastUserIndex(req.messages);
  if (at === -1) return { text: HELP };
  const user = contentText(req.messages[at]!.content);
  const has = (t: string) => (req.tools ?? []).some((x) => x.name === t);

  if (user.startsWith('[App event')) {
    if (/but it failed/.test(user))
      return {
        text: 'That didn’t work, so nothing changed. Use Change to fix the details, or ask me again.',
      };
    const link = /Link: (\/teach\S*?)\.?\s/.exec(`${user} `)?.[1];
    return { text: link ? `Done. [Open it](${link}) to check.` : 'Done.' };
  }
  const results = toolResultsSince(req.messages, at);
  if (results.length && req.messages[req.messages.length - 1]?.role === 'tool') {
    return afterTools(results, user, batchesOf(systemText(req)), has);
  }
  return answerRequest(req, user);
}

let installed = false;

/** Registers the demo brain for the fake provider (not under Vitest, where tests register their own fixtures). */
export function installDemoBrainIfFake(): void {
  if (installed || process.env.VITEST) return;
  installed = true;
  const env = getEnv();
  if (env.ai.provider === 'openrouter' && env.ai.apiKey) return;
  registerAiFixture(ASSISTANT_TASK, (req) => demoBrain(req));
}
