/** Provider-neutral chat types used by the AI gateway. */

export interface AiToolCall {
  id: string;
  name: string;
  /** Raw JSON string from the model. Parse with the tool's zod schema. */
  arguments: string;
}

export type AiMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string; toolCalls?: AiToolCall[] }
  | { role: 'tool'; content: string; toolCallId: string };

/** JSON Schema object (as produced by `z.toJSONSchema`). */
export type JsonSchema = Record<string, unknown>;

export interface AiToolSpec {
  name: string;
  description: string;
  parameters: JsonSchema;
}

export interface ProviderUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  /** USD (OpenRouter credits); null when unknown. */
  costUsd: number | null;
}

export interface ProviderRequest {
  /** Task name: fixture key for the fake provider and the `task` column in ai_usage. */
  task: string;
  model: string;
  messages: AiMessage[];
  temperature?: number;
  maxTokens?: number;
  responseFormat?: { name: string; schema: JsonSchema; strict: boolean };
  tools?: AiToolSpec[];
  toolChoice?: 'auto' | 'none' | 'required' | { name: string };
  signal?: AbortSignal;
}

export type FinishReason = 'stop' | 'length' | 'tool_calls' | 'content_filter' | 'error' | 'unknown';

export interface ProviderResponse {
  text: string;
  toolCalls: AiToolCall[];
  finishReason: FinishReason;
  usage: ProviderUsage;
  /** The model that actually served the request. */
  model: string;
  generationId: string | null;
}

export type ProviderStreamChunk =
  | { type: 'text'; delta: string }
  | { type: 'tool_call'; index: number; id?: string; name?: string; argumentsDelta: string }
  | {
      type: 'done';
      finishReason: FinishReason;
      usage: ProviderUsage;
      model: string;
      generationId: string | null;
    };

export interface AiProvider {
  readonly name: 'openrouter' | 'fake';
  chat(request: ProviderRequest): Promise<ProviderResponse>;
  stream(request: ProviderRequest): AsyncIterable<ProviderStreamChunk>;
}
