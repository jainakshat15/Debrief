/** Shapes shared by the assistant's server code, route and client UI. Isomorphic (no server imports). */

export const ASSISTANT_ACTION_STATES = ['proposed', 'confirmed', 'done', 'cancelled', 'failed'] as const;
export type AssistantActionState = (typeof ASSISTANT_ACTION_STATES)[number];

/** One line of trusted detail on a confirm card, resolved on the server from ids in the proposal. */
export interface ActionDetail {
  label: string;
  value: string;
  /** The id is not in this workspace (or no longer exists): show a warning. */
  warn?: boolean;
}

/** A field of an action's input the teacher can edit with "Change" (top level or one level deep). */
export interface EditableField {
  /** Dot path into the input, e.g. "title" or "fields.marks". */
  path: string;
  label: string;
  type: 'text' | 'longtext' | 'number' | 'boolean' | 'date' | 'time' | 'datetime' | 'select';
  value: string | number | boolean | null;
  options?: string[];
  required: boolean;
}

/** A proposed (or finished) action as the confirm card shows it. */
export interface ActionView {
  id: string;
  tool: string;
  feature: string;
  /** Card heading ("Schedule a class"). */
  title: string;
  /** One line saying exactly what will happen. */
  summary: string;
  details: ActionDetail[];
  status: AssistantActionState;
  /** The (validated) input the action will run with. */
  input: unknown;
  fields: EditableField[];
  error: string | null;
  /** Where to see the result once done. */
  link: string | null;
  messageId: string | null;
  createdAt: string;
}

export interface ToolActivity {
  id: string;
  label: string;
  status: 'running' | 'done' | 'error';
}

export interface ChatError {
  code: string;
  message: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  actions: ActionView[];
  tools: ToolActivity[];
  error?: ChatError;
  createdAt: string;
}

export interface ThreadView {
  id: string;
  messages: ChatMessage[];
}

/** Server-sent events of `POST /api/assistant/stream`, in order. */
export type AssistantStreamEvent =
  | { type: 'thread'; threadId: string }
  | { type: 'text'; delta: string }
  | { type: 'tool'; callId: string; label: string; status: ToolActivity['status'] }
  | { type: 'action'; action: ActionView }
  | { type: 'error'; code: string; message: string }
  | { type: 'done'; threadId: string };
