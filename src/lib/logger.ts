import 'server-only';
import pino, { type Logger as PinoLogger } from 'pino';
import { idFor } from './ids';

/**
 * JSON logger (pino). Log ids, never PII or secrets: emails, tokens, passwords, cookies, API keys and webhook
 * payload bodies are redacted by path. Use `logger.child({ requestId, userId, orgId, feature })` for context.
 */
export type Logger = PinoLogger;

const REDACT_PATHS = [
  'password',
  '*.password',
  'token',
  '*.token',
  'accessToken',
  '*.accessToken',
  'refreshToken',
  '*.refreshToken',
  'idToken',
  '*.idToken',
  'secret',
  '*.secret',
  'apiKey',
  '*.apiKey',
  'authorization',
  '*.authorization',
  'headers.authorization',
  'headers.cookie',
  'cookie',
  '*.cookie',
  'email',
  '*.email',
  'to',
  '*.to',
  'phone',
  '*.phone',
];

function resolveLevel(): string {
  const fromEnv = process.env.LOG_LEVEL;
  if (fromEnv) return fromEnv;
  if (process.env.NODE_ENV === 'test' || process.env.VITEST) return 'silent';
  return process.env.NODE_ENV === 'production' ? 'info' : 'debug';
}

const globalForLogger = globalThis as unknown as { __debriefLogger?: PinoLogger };

export const logger: Logger =
  globalForLogger.__debriefLogger ??
  pino({
    level: resolveLevel(),
    base: { app: 'debrief' },
    redact: { paths: REDACT_PATHS, censor: '[redacted]' },
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: { level: (label) => ({ level: label }) },
    serializers: { err: pino.stdSerializers.err, error: pino.stdSerializers.err },
  });
globalForLogger.__debriefLogger = logger;

export function newRequestId(): string {
  return idFor('request');
}

export interface LogContext {
  requestId?: string;
  userId?: string | null;
  orgId?: string | null;
  feature?: string | null;
  job?: string;
  jobId?: string;
  [key: string]: unknown;
}

export function childLogger(context: LogContext): Logger {
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(context)) if (v !== undefined && v !== null) clean[k] = v;
  return logger.child(clean);
}

/** Summarises an unknown error for logs without leaking payloads. */
export function errorForLog(error: unknown): Record<string, unknown> {
  if (error instanceof Error) {
    const out: Record<string, unknown> = { name: error.name, message: error.message, stack: error.stack };
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string') out.code = code;
    if (error.cause instanceof Error) out.cause = { name: error.cause.name, message: error.cause.message };
    return out;
  }
  return { value: String(error) };
}
