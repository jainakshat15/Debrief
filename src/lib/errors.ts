import type { ZodError } from 'zod';

/** Every expected failure in the app maps to one of these codes. */
export const ERROR_CODES = [
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'VALIDATION',
  'CONFLICT',
  'FEATURE_DISABLED',
  'LIMIT_REACHED',
  'RATE_LIMITED',
  'EXTERNAL_SERVICE',
  'INTERNAL',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export const HTTP_STATUS: Readonly<Record<ErrorCode, number>> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  VALIDATION: 422,
  CONFLICT: 409,
  FEATURE_DISABLED: 403,
  LIMIT_REACHED: 402,
  RATE_LIMITED: 429,
  EXTERNAL_SERVICE: 502,
  INTERNAL: 500,
};

const DEFAULT_MESSAGES: Readonly<Record<ErrorCode, string>> = {
  UNAUTHENTICATED: 'Please sign in to continue.',
  FORBIDDEN: "You don't have access to this.",
  NOT_FOUND: "We couldn't find that.",
  VALIDATION: 'Please check the highlighted fields.',
  CONFLICT: 'This was changed by someone else. Refresh and try again.',
  FEATURE_DISABLED: "This feature isn't turned on.",
  LIMIT_REACHED: "You've reached the limit for your plan.",
  RATE_LIMITED: 'Too many requests. Please wait a moment and try again.',
  EXTERNAL_SERVICE: 'A service we depend on is not responding. Please try again shortly.',
  INTERNAL: 'Something went wrong on our side. Please try again.',
};

/** Field path (dot separated, e.g. `items.0.title`) → messages. `_form` holds form-level messages. */
export type FieldErrors = Record<string, string[]>;

export type ExternalProvider = 'openrouter' | 'recall' | 'storage' | 'email' | 'google' | (string & {});

export interface AppErrorOptions {
  message?: string;
  fieldErrors?: FieldErrors;
  /** The feature key for FEATURE_DISABLED. */
  feature?: string;
  /** The provider for EXTERNAL_SERVICE. */
  provider?: ExternalProvider;
  /** Seconds the client should wait (RATE_LIMITED, EXTERNAL_SERVICE). */
  retryAfterSec?: number;
  /** Whether a retry might succeed (jobs use this to decide whether to back off or dead-letter). */
  retryable?: boolean;
  cause?: unknown;
}

export class AppError extends Error {
  override readonly name = 'AppError';
  readonly code: ErrorCode;
  readonly status: number;
  readonly fieldErrors?: FieldErrors;
  readonly feature?: string;
  readonly provider?: ExternalProvider;
  readonly retryAfterSec?: number;
  readonly retryable: boolean;

  constructor(code: ErrorCode, options: AppErrorOptions = {}) {
    super(options.message ?? DEFAULT_MESSAGES[code], { cause: options.cause });
    this.code = code;
    this.status = HTTP_STATUS[code];
    if (options.fieldErrors) this.fieldErrors = options.fieldErrors;
    if (options.feature) this.feature = options.feature;
    if (options.provider) this.provider = options.provider;
    if (options.retryAfterSec !== undefined) this.retryAfterSec = options.retryAfterSec;
    this.retryable =
      options.retryable ?? (code === 'EXTERNAL_SERVICE' || code === 'RATE_LIMITED' || code === 'INTERNAL');
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}

// ---------- constructors ----------

export const unauthenticated = (message?: string) => new AppError('UNAUTHENTICATED', { message });
export const forbidden = (message?: string) => new AppError('FORBIDDEN', { message });
/** `notFound('Class')` → "Class not found." */
export const notFound = (entity?: string) =>
  new AppError('NOT_FOUND', { message: entity ? `${entity} not found.` : undefined });
export const validation = (fieldErrors: FieldErrors, message?: string) =>
  new AppError('VALIDATION', { fieldErrors, message });
export const conflict = (message?: string) => new AppError('CONFLICT', { message });
export const featureDisabled = (feature: string) =>
  new AppError('FEATURE_DISABLED', { feature, retryable: false });
export const limitReached = (message?: string) => new AppError('LIMIT_REACHED', { message });
export const rateLimited = (retryAfterSec?: number) => new AppError('RATE_LIMITED', { retryAfterSec });
export const external = (
  provider: ExternalProvider,
  cause?: unknown,
  options: Omit<AppErrorOptions, 'provider' | 'cause'> = {},
) => new AppError('EXTERNAL_SERVICE', { ...options, provider, cause });
export const internal = (message?: string, cause?: unknown) =>
  new AppError('INTERNAL', { message, cause });

/** Converts a zod error into a VALIDATION AppError with dot-path field errors. */
export function fromZodError(error: ZodError, message?: string): AppError {
  const fieldErrors: FieldErrors = {};
  for (const issue of error.issues) {
    const key = issue.path.length ? issue.path.map(String).join('.') : '_form';
    (fieldErrors[key] ??= []).push(issue.message);
  }
  return validation(fieldErrors, message);
}

// ---------- public shape ----------

/** What crosses the wire to the client. Never contains stacks, SQL or causes. */
export interface PublicError {
  code: ErrorCode;
  message: string;
  fieldErrors?: FieldErrors;
  feature?: string;
  provider?: string;
  retryAfterSec?: number;
  requestId?: string;
}

/** Maps any thrown value to a safe public error. Unknown errors become INTERNAL with a generic message. */
export function toPublicError(error: unknown, requestId?: string): PublicError {
  const base: PublicError = isAppError(error)
    ? {
        code: error.code,
        message: error.code === 'INTERNAL' ? DEFAULT_MESSAGES.INTERNAL : error.message,
        ...(error.fieldErrors ? { fieldErrors: error.fieldErrors } : {}),
        ...(error.feature ? { feature: error.feature } : {}),
        ...(error.provider ? { provider: error.provider } : {}),
        ...(error.retryAfterSec !== undefined ? { retryAfterSec: error.retryAfterSec } : {}),
      }
    : { code: 'INTERNAL', message: DEFAULT_MESSAGES.INTERNAL };
  return requestId ? { ...base, requestId } : base;
}

export function httpStatusOf(error: unknown): number {
  return isAppError(error) ? error.status : 500;
}

/** Re-throws Next.js control-flow errors (redirect, notFound, dynamic usage) untouched. */
export function isNextControlFlowError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const digest = (error as { digest?: unknown }).digest;
  if (typeof digest !== 'string') return false;
  return (
    digest.startsWith('NEXT_REDIRECT') ||
    digest.startsWith('NEXT_NOT_FOUND') ||
    digest.startsWith('NEXT_HTTP_ERROR_FALLBACK') ||
    digest === 'DYNAMIC_SERVER_USAGE' ||
    digest.startsWith('BAILOUT_TO_CLIENT_SIDE_RENDERING') ||
    digest === 'HANGING_PROMISE_REJECTION'
  );
}
