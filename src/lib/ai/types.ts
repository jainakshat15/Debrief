/** Provider-neutral chat types used by the AI gateway. */

export interface AiToolCall {
  id: string;
  name: string;
  /** Raw JSON string from the model. Parse with the tool's zod schema. */
  arguments: string;
  /** Fields only this provider knows (Gemini's signature); they must go back exactly as they came. */
  extra?: Record<string, unknown>;
}

/**
 * A piece of a multimodal user message.
 * - `text`: plain text.
 * - `image`: an image by `https:` URL or `data:image/<png|jpeg|webp|gif>;base64,…` URL.
 * - `file`: a PDF as a `data:application/pdf;base64,…` URL (OpenRouter's `file` part; scanned PDFs need a model with
 *   native PDF/vision input, or `pdfEngine: 'mistral-ocr'`).
 */
export type AiContentPart =
  | { type: 'text'; text: string }
  | { type: 'image'; url: string; detail?: 'auto' | 'low' | 'high' }
  | { type: 'file'; filename: string; data: string };

/** User message content: a string, or parts (text, images, PDFs). */
export type AiUserContent = string | AiContentPart[];

/** How OpenRouter reads PDF parts: model-native, OCR (scans; paid per page) or text conversion. */
export type AiPdfEngine = 'native' | 'mistral-ocr' | 'cloudflare-ai';

export type AiMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: AiUserContent }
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
  /** PDF parser for `file` parts (OpenRouter `file-parser` plugin); default: provider's choice. */
  pdfEngine?: AiPdfEngine;
  signal?: AbortSignal;
}

export type FinishReason = 'stop' | 'length' | 'tool_calls' | 'content_filter' | 'error' | 'unknown';

export interface ProviderResponse {
  /** The same answer as before, read again by a job that started over: not counted twice. */
  again?: boolean;
  /** The answer was no good: don't use it again. */
  forget?: () => Promise<void>;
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
  | { type: 'tool_call'; index: number; id?: string; name?: string; argumentsDelta: string; extra?: Record<string, unknown> }
  | {
      type: 'done';
      finishReason: FinishReason;
      usage: ProviderUsage;
      model: string;
      generationId: string | null;
    };

export interface AiProvider {
  readonly name: string;
  chat(request: ProviderRequest): Promise<ProviderResponse>;
  stream(request: ProviderRequest): AsyncIterable<ProviderStreamChunk>;
}
