import type { z } from 'zod';
import type { TeacherContext } from '@/lib/context';
import type { FeatureKey } from '@/lib/features/keys';

/**
 * Assistant tools contributed by features (`src/features/<key>/assistant.ts`, loaded via the manifest).
 * `read` tools run immediately; `action` tools are proposed, shown in a confirm card, and run only after the teacher
 * confirms (assistant_actions). Tools are only offered when their feature is effective for the teacher.
 */
export interface AssistantTool<S extends z.ZodType = z.ZodType> {
  /** Unique, snake_case, e.g. "scheduling_list_classes". */
  readonly name: string;
  readonly feature: FeatureKey;
  readonly kind: 'read' | 'action';
  /** What the model sees: when to use the tool and what it returns. */
  readonly description: string;
  readonly input: S;
  /** Extra condition checked when tools are offered (e.g. the bot tool needs a Recall key). Default: available. */
  available?(): boolean;
  /** One-line human summary for the confirm card ("Schedule 'Graphs II' on Thu 18:00 for DSA Batch 7"). */
  summarize?(input: z.output<S>): string;
  /** Runs the tool for the teacher. Must enforce tenancy like any service. Method syntax keeps params bivariant. */
  run(input: z.output<S>, ctx: TeacherContext): Promise<unknown>;
}

export function defineAssistantTool<S extends z.ZodType>(tool: AssistantTool<S>): AssistantTool<S> {
  if (!/^[a-z][a-z0-9_]{2,63}$/.test(tool.name)) throw new Error(`Invalid assistant tool name: ${tool.name}`);
  return tool;
}
