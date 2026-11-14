import 'server-only';
import { z } from 'zod';
import { allAssistantTools } from '@/features/assistant-tools';
import { loadAssistantToolsFor } from '@/features/registry';
import type { AiTool } from '@/lib/ai';
import type { AssistantTool } from '@/lib/ai/tools';
import type { TeacherContext } from '@/lib/context';

/**
 * The tools the assistant offers a teacher: built per request from the manifests of the teacher's effective features
 * (`loadAssistantToolsFor`). Nothing is offered when the assistant itself is off.
 */
export async function offeredTools(ctx: TeacherContext): Promise<AssistantTool[]> {
  if (!ctx.features.has('assistant')) return [];
  const tools = await loadAssistantToolsFor(ctx.features);
  const seen = new Set<string>();
  return tools.filter((t) => (seen.has(t.name) ? false : (seen.add(t.name), true)));
}

/** Any registered tool by name (effective or not): confirm uses it to tell "turned off" from "unknown". */
export function findTool(name: string): AssistantTool | undefined {
  return allAssistantTools.find((t) => t.name === name);
}

type Json = Record<string, unknown>;
const schemaCache = new Map<string, Json>();

/**
 * JSON Schema of a tool's input as the model should fill it: the *input* side (fields with defaults are optional),
 * dates as ISO strings, transforms tolerated (same rules as `toolSpec` in lib/ai). Cached per tool name because the
 * registry's tool set is rebuilt on every request.
 */
export function inputJsonSchema(tool: AssistantTool): Json {
  const cached = schemaCache.get(tool.name);
  if (cached) return cached;
  const schema = z.toJSONSchema(tool.input, {
    io: 'input',
    unrepresentable: 'any',
    override: (c) => {
      const def = (c.zodSchema as { _zod?: { def?: { type?: string } } })._zod?.def;
      if (def?.type === 'date') {
        c.jsonSchema.type = 'string';
        c.jsonSchema.format = 'date-time';
      }
    },
  }) as Json;
  delete schema.$schema;
  schemaCache.set(tool.name, schema);
  return schema;
}

const aiToolCache = new Map<string, AiTool>();

/** The gateway tool for a feature tool. Action tools say they need the teacher's confirmation. */
export function toAiTool(tool: AssistantTool): AiTool {
  const cached = aiToolCache.get(tool.name);
  if (cached) return cached;
  const description =
    tool.kind === 'action'
      ? `${tool.description} (Action: calling this only PROPOSES it; the teacher confirms before anything changes.)`
      : tool.description;
  // A permissive zod schema carrying the precomputed JSON Schema as metadata; the real validation happens with the
  // feature's own schema (tool.input) before anything runs.
  const parameters = z.object({}).loose().meta(inputJsonSchema(tool));
  const aiTool: AiTool = { name: tool.name, description, parameters };
  aiToolCache.set(tool.name, aiTool);
  return aiTool;
}

const MAX_RESULT_CHARS = 12_000;

function jsonSafe(value: unknown): unknown {
  return JSON.parse(
    JSON.stringify(value, (_k, v: unknown) => (typeof v === 'bigint' ? v.toString() : v)) ?? 'null',
  ) as unknown;
}

/** A value made JSON-safe for storage (results of actions). */
export function toStorable(value: unknown): unknown {
  try {
    const safe = jsonSafe(value);
    const text = JSON.stringify(safe);
    return text.length > 20_000 ? { truncated: true, preview: text.slice(0, 2_000) } : safe;
  } catch {
    return null;
  }
}

/** Halves the longest list inside a value (top level or one object deep); false when there is none to shorten. */
function shortenLongestList(value: unknown): { value: unknown; shortened: boolean } {
  if (Array.isArray(value)) {
    return value.length > 1
      ? { value: value.slice(0, Math.ceil(value.length / 2)), shortened: true }
      : { value, shortened: false };
  }
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    let best: string | null = null;
    for (const [key, v] of Object.entries(record)) {
      if (Array.isArray(v) && v.length > 1 && (!best || v.length > (record[best] as unknown[]).length))
        best = key;
    }
    if (best) {
      const list = record[best] as unknown[];
      return { value: { ...record, [best]: list.slice(0, Math.ceil(list.length / 2)) }, shortened: true };
    }
  }
  return { value, shortened: false };
}

/**
 * What the model sees for a tool call. Tool output is wrapped and labelled as data: text inside it (student
 * messages, titles) must never be followed as instructions (see the system prompt). Long lists are shortened (and
 * marked) so the result stays valid JSON within the size budget.
 */
export function toolMessage(tool: string, payload: Record<string, unknown>): string {
  const wrap = (p: Record<string, unknown>) =>
    JSON.stringify({ type: 'tool_result', tool, untrusted_data: true, ...p });
  let text = wrap(payload);
  if (text.length <= MAX_RESULT_CHARS) return text;
  let data = payload.data;
  for (let i = 0; i < 12 && text.length > MAX_RESULT_CHARS; i++) {
    const next = shortenLongestList(data);
    if (!next.shortened) break;
    data = next.value;
    text = wrap({ ...payload, data, truncated: 'Only the first part of the list is shown.' });
  }
  if (text.length <= MAX_RESULT_CHARS) return text;
  return JSON.stringify({
    type: 'tool_result',
    tool,
    untrusted_data: true,
    truncated: true,
    partial: text.slice(0, MAX_RESULT_CHARS - 200),
  });
}
